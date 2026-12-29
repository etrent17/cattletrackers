# Login Hardening Plan — Input Length Limits & IP-Spoofing Resistance

Date: 2026-12-29
Branch: `fix/en-us` (cut a new branch, e.g. `security/login-hardening`, from `main` when implementation starts)
Status: **Plan only — no code changes yet**

## 1. Goal

Make the login path (`POST /api/auth/login`, and the sibling `setup` / `register` / `demo`
routes) solid against two specific abuse classes:

1. **Oversized inputs ("250-character" attacks):** very long emails or passwords that pass
   today's validation, burn CPU in argon2, or bloat DB queries.
2. **IP spoofing:** an attacker forging `X-Forwarded-For` to reset the rate limiter, and
   distributed (many-IP) guessing against a single account.

Non-goals for this phase: password reset flows, MFA, CAPTCHA, replacing the in-memory rate
limiter with Redis.

## 2. Verified current state (facts, not assumptions)

| Area | Current behavior | Gap |
|---|---|---|
| Body size | `express.json({ limit: '100kb' })` in `app.js` | OK globally, but 100 KB is generous for auth endpoints |
| Login email rule | `body('email').isString().trim().toLowerCase().isEmail()` | No max length. A 250-char email passes `isEmail()` and reaches Postgres. `users.email` is unbounded `TEXT` (`db.js` line 53) |
| Login password rule | `body('password').isString().notEmpty()` | **No max length.** A multi-KB password is passed to `argon2.verify()` (memory-hard = expensive per call). Setup/register cap at 128; login does not |
| Rate limiting | `express-rate-limit` v8, default key = `req.ip`, 20 req / 15 min on login/setup/register | IP-only. No per-account limit → credential stuffing from a botnet is unthrottled |
| Proxy trust | `app.set('trust proxy', 1)` hardcoded in `app.js` | Correct **only** while the app is reachable exclusively through the host-managed tunnel. If port 3000 is ever exposed directly, a spoofed `X-Forwarded-For` from the attacker's own socket is trusted and resets the limiter |
| Timing | `lib/password.js` verifies a `dummyHash` for unknown emails | Good — keep |
| Session | `req.session.regenerate()` on login (`startSession`) | Good — keep |
| Tests | `test/api/rate-limit.test.js` runs the limiter on; `test/api/auth.test.js` covers happy/error paths | Nothing covers oversized inputs or XFF handling |
| CI | `.github/workflows/test.yml`: landing tests → `npm test` → Playwright e2e | No security-focused step; new env vars would need documenting |

## 3. Phase 1 — Input length limits (the "250 character" fix)

### 3.1 Shared validation rules

Create `lib/validation.js` exporting the canonical rules so login/setup/register/password
can never drift apart again:

```js
const { body } = require('express-validator');

// RFC 5321 caps a mail path at 254 chars; anything longer is abuse, not an address.
const MAX_EMAIL_LEN = 254;
// Matches the existing setup/register cap so a password that can be set can be sent.
const MAX_PASSWORD_LEN = 128;

const emailRule = body('email')
  .isString().trim().toLowerCase()
  .isLength({ max: MAX_EMAIL_LEN }).withMessage('Enter a valid email')
  .isEmail().withMessage('Enter a valid email');

const loginPasswordRule = body('password')
  .isString()
  .isLength({ min: 1, max: MAX_PASSWORD_LEN }).withMessage('Enter your password')
  .bail();
```

Notes:
- The `isLength({ max })` check runs **before** `isEmail()` and before any hashing, so an
  oversized value is rejected with a 400 without touching argon2 or Postgres.
- Login password max (128) deliberately equals the setup cap: a user can never hold a
  password the login route would refuse to verify. Do **not** pick a smaller login cap
  (e.g. 72) — that would lock out legitimate users whose password is 73–128 chars.

### 3.2 Apply to all auth routes

- `POST /login`: swap in `emailRule` + `loginPasswordRule`.
- `POST /setup`, `POST /register`: reuse `emailRule`; keep the existing 10–128 password rule.
- `POST /password`: add `isLength({ max: 128 })` to `newPasswordRule` (it already has min 10 / max 128 — verify and unify via the shared module).
- `POST /demo`: no body fields; no change.

### 3.3 Defense in depth (optional, same phase)

- **Tighter body limit on auth routes:** mount `express.json({ limit: '10kb' })` on the
  auth router before the handlers (Express 5 allows router-level parsers). A login JSON
  body is never legitimately large.
- **DB constraint (separate migration, decide separately):** change `users.email` from
  `TEXT` to `TEXT CHECK (char_length(email) <= 254)`, or leave the column and rely on app
  validation. Recommendation: app-level only for now; a `CHECK` constraint is a nice
  follow-up but requires a migration and touches existing rows.

### 3.4 Frontend (`src/auth.js`, `public/login.html`)

- Add `maxlength="254"` to the email input and `maxlength="128"` to the password input in
  `login.html` (UX only — the server rule is the real gate).
- No logic change needed in `src/auth.js`; it already surfaces `data.error` from 400s.

## 4. Phase 2 — IP-spoofing resistance

### 4.1 Make proxy trust explicit and configurable

Replace the hardcoded `app.set('trust proxy', 1)` with:

```js
// Number of trusted proxy hops in front of the app (host tunnel = 1).
// 0 means "never trust X-Forwarded-For" — required if the port is ever exposed directly.
const trustProxy = process.env.TRUST_PROXY ?? '1';
app.set('trust proxy', trustProxy === 'false' ? false : Number(trustProxy));
```

- Default stays `1` (current tunnel topology, no behavior change).
- Document in `.env.example` and `docs/deployment.md`: **the app container must never be
  published to a public interface**; with `TRUST_PROXY=0` the limiter keys on the socket
  address and XFF spoofing becomes impossible, at the cost of losing the real client IP
  behind the tunnel.
- Startup guard: if `NODE_ENV=production` and `TRUST_PROXY` is unset, log the effective
  value once so misconfiguration is visible in `docker logs`.

### 4.2 Two-factor rate limiting on login (per-IP **and** per-account)

Add a second limiter keyed on the submitted account, so a botnet spread over thousands of
IPs still cannot hammer one account:

```js
// Existing per-IP limiter stays as-is (20 / 15 min).
const accountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipLimit,
  keyGenerator: (req) => `acct:${(req.body?.email || '').toLowerCase()}`,
  message: { error: 'Too many attempts for this account. Please try again later.' },
});

router.post('/login', limiter, accountLimiter, emailRule, loginPasswordRule, validate, ...);
```

- Key on the **normalized** email (post-trim/lowercase) so case/whitespace variants don't
  create fresh buckets.
- Apply the same `accountLimiter` to `/setup` and `/register` (they share the limiter today).
- Note: keying on user input means an attacker can exhaust *someone else's* bucket (deny a
  legitimate user's logins). Acceptable trade-off at limit 10/15 min with a 15-min window;
  document it. If it ever matters, the fix is exponential backoff per account in the DB.

### 4.3 Keep express-rate-limit validation happy

v8 logs a validation error when `trust proxy` is set with the default key generator.
After 4.1/4.2, run the app once with `NODE_ENV=production` and confirm no
`ERR_ERL_*` validation warnings appear in logs; pin the resolution (e.g. explicit
`validate: { keyGeneratorIpFallback: ... }` or the trust-proxy setting it asks for) in the
PR notes.

### 4.4 Deployment check (ops, not code)

- Confirm in `docker-compose*.yml` that the app service publishes no host port in
  production/staging (tunnel dials the container network directly).
- Add one line to `TUNNEL-VALIDATION-RUNBOOK.md`: verify that a request with a forged
  `X-Forwarded-For` sent **through** the tunnel does not change the limiter bucket
  (the tunnel overwrites XFF; a direct-to-container request would — which is why 4.1's
  "never expose the port" rule matters).

## 5. Phase 3 — Tests

All new tests go in `test/api/` and run in the existing `npm test` job (no new CI infra
needed for the tests themselves):

1. **`test/api/auth-input-limits.test.js`** (new)
   - Login with a 250-char email → 400, and no user row created / no 500.
   - Login with a 5,000-char password → 400 (fast; assert response time < 1 s to prove
     argon2 was not invoked — or simply assert 400 and rely on the rule ordering).
   - Setup with a 250-char email → 400.
   - Password change with a 200-char `newPassword` → 400.
   - Boundary: 254-char email format-valid → not rejected for length; 255-char → 400.
2. **`test/api/login-account-limit.test.js`** (new)
   - With `RATE_LIMIT_DISABLED=true` for the IP limiter path is *not* an option (skip is
     global); instead run this file with the limiter on (like `rate-limit.test.js`) and
     assert the 11th attempt for one email returns the account-limit message even when the
     IP bucket still has room (use distinct synthetic emails to stay under the IP cap).
3. **XFF behavior test** (new, small)
   - Boot the app with `TRUST_PROXY=1` (test helper override) and send two requests with
     different `X-Forwarded-For` values from the same agent; assert `req.ip`-derived
     buckets differ — this *documents* that trust-proxy=1 trusts XFF, which is exactly
     why 4.1's deployment rule exists. A second case with `TRUST_PROXY=0` asserts the
     bucket does **not** change under spoofed XFF.
4. Update `test/api/rate-limit.test.js` only if the new limiters change its counters.

## 6. Phase 4 — CI workflow updates (eventually, after Phases 1–3 land)

In `.github/workflows/test.yml`:

1. **Env passthrough:** add `TRUST_PROXY: "1"` (and keep `RATE_LIMIT_DISABLED` unset for
   the rate-limit file, as today) so the new tests exercise the same trust model as prod.
2. **Security step (small, separate job or step):** `npm audit --audit-level=high`
   (non-blocking at first: `continue-on-error: true` for one sprint, then flip to
   blocking) plus a grep-style check that no route under `routes/auth.js` calls
   `verifyPassword`/`hashPassword` before `validate` — cheap regression guard for rule
   ordering. (Optional; skip if it proves fiddly.)
3. **E2E:** extend the Playwright login smoke (if one exists in `e2e/`) with a
   250-character-password attempt asserting the inline error appears and no navigation
   occurs.
4. **Docs sync:** PR checklist item — any new `process.env` read must appear in
   `.env.example` (`TRUST_PROXY` is the first candidate).

`docker-smoke.yml` / `docker-publish.yml`: no changes expected; revisit only if the
auth router gains its own body parser that affects container startup.

## 7. Rollout order & acceptance criteria

| Step | Deliverable | Acceptance |
|---|---|---|
| 1 | `lib/validation.js` + auth routes updated | 250-char email/password → 400 on login, setup, register, password change; existing `auth.test.js` still green |
| 2 | `TRUST_PROXY` env + `.env.example` + docs | Default behavior unchanged (tunnel topology); `TRUST_PROXY=0` ignores XFF |
| 3 | `accountLimiter` on login/setup/register | 11th failed attempt for one email → 400-series limit message within the IP cap |
| 4 | New test files | `npm test` green locally against `cattle-test-pg` and in CI |
| 5 | CI workflow updates | Tests workflow passes with new env; audit step in place |
| 6 | Docs | `docs/authentication-and-users.md`, `docs/security-audit.md`, `docs/deployment.md`, `TUNNEL-VALIDATION-RUNBOOK.md` updated to match |

## 8. Risks & open questions

- **Lockout risk:** capping login password at 128 is safe only because setup/register
  already cap at 128 — verified. If any legacy account somehow holds a longer hash, those
  users get a 400 instead of a 401; check `SELECT max(length(...))` is not applicable
  (hashes are fixed-format), so no migration check is needed.
- **Bucket-exhaustion DoS** via `accountLimiter` (section 4.2) — accepted, documented.
- **In-memory limiter** resets on container restart and doesn't share across instances —
  known limitation, out of scope (single-container deployment today).
- **Open question for the team:** should `TRUST_PROXY` default to `1` (current topology)
  or should we flip the default to `0` and require the tunnel to pass client IP another
  way? Recommendation: keep `1`, add the deployment guard rail.
