# Step 1 Completion Plan — Login Input Length Limits

Date: 2026-12-29
Branch: `security/login-hardening` (cut from `main`)
Parent plan: `plan/2026-12-29/login-hardening-plan.md` §3 (Phase 1)
Scope: **Step 1 only** — shared validation module, auth-route wiring, boundary tests.
Out of scope here: `TRUST_PROXY`, per-account limiter, CI workflow changes (Steps 2–5).

## 1. Verified state right now

| Item | Status |
|---|---|
| Branch `security/login-hardening` from `main` | ✅ created, checked out |
| `lib/validation.js` (new) | ✅ written — `emailRule`, `loginPasswordRule`, `newPasswordRule()`, `MAX_EMAIL_LEN=254`, `MAX_PASSWORD_LEN=128` |
| `routes/auth.js` — import of shared rules | ✅ line 8 |
| `routes/auth.js` — local duplicate rules removed | ✅ old lines 39–41 deleted |
| `routes/auth.js` — `/setup` uses `newPasswordRule()` | ✅ line 131 |
| `routes/auth.js` — `/register` uses `newPasswordRule()` | ✅ line 158 |
| `routes/auth.js` — `/login` uses `loginPasswordRule` | ✅ line 177 (was `body('password').isString().notEmpty()`) |
| `node --check` on both files | ✅ passes |
| Tests for the new limits | ❌ not written |
| Full suite run | ❌ not run |
| Frontend `maxlength` | ❌ not added |
| Docs updated | ❌ not updated |
| Commit | ❌ not made |

`git status`: `M routes/auth.js`, `?? lib/validation.js`, `?? plan/2026-12-29/`, plus three pre-existing untracked docs files that are **not** part of this work (`docs/handoff-emil-design.md`, `docs/landing-copy-draft.md`, `docs/landing-copy-test.html`) — leave them alone.

## 2. Remaining work, in order

### 2.1 Unify the password-change route (small, do first)

`routes/auth.js` lines 233–235 still declare the rules inline:

```js
body('currentPassword').isString().withMessage(CURRENT_PASSWORD_MSG).bail().notEmpty().withMessage(CURRENT_PASSWORD_MSG),
body('newPassword').isString().withMessage(NEW_PASSWORD_MSG).bail()
  .isLength({ min: 10, max: 128 }).withMessage(NEW_PASSWORD_MSG),
```

It is already capped at 128, so this is **not a security gap** — it is a drift risk. Replace the
`newPassword` rule with `newPasswordRule(NEW_PASSWORD_MSG)` so the cap lives in one place.
`currentPassword` keeps its own rule (different message, no length policy).

Acceptance: `/password` still returns `New password must be 10 to 128 characters` for a 9-char
and a 200-char `newPassword`; existing `test/api/password.test.js` stays green.

### 2.2 Write `test/api/auth-input-limits.test.js`

Follow the house style of `test/api/auth.test.js` (node:test + `describe`/`test`, `useDatabase()`,
`createUser`, `agent`). Cases:

| # | Request | Expect |
|---|---|---|
| 1 | login, 250-char email, valid password | 400 `Enter a valid email`; no 500 |
| 2 | login, 255-char email | 400 |
| 3 | login, 254-char format-valid email | **not** 400-for-length (401 unknown user is fine) |
| 4 | login, 5,000-char password | 400 `Enter your password` |
| 5 | login, 129-char password | 400 |
| 6 | login, 128-char password | not 400-for-length (401 is fine) |
| 7 | login, empty password | 400 |
| 8 | setup, 250-char email | 400 `Enter a valid email` |
| 9 | setup, 129-char password | 400 `Password must be 10 to 128 characters` |
| 10 | password change, 200-char `newPassword` | 400 (after 2.1) |
| 11 | oversized login does not reach argon2 | assert 400 and elapsed < ~1 s |

Note on #3/#6: `isEmail()` on a 254-char address must still be *format*-valid for the test to be
meaningful — build it as `'a'.repeat(242) + '@example.com'` (242 + 12 = 254) and confirm the
local-part length is acceptable to the validator; if `isEmail()` rejects it for local-part length,
switch the assertion to "rejected with the email message, not a 500" and document it.

### 2.3 Run the suite

```bash
export PATH="/home/openterminal/.nvm/versions/node/v26.14.0/bin:$PATH"
TEST_DATABASE_URL=postgres://postgres@localhost:5432/cattle_test npm test
```

Needs a disposable Postgres (the suite truncates it). If no local instance is reachable, this is a
**blocker to report**, not something to work around by skipping tests.

Acceptance: `auth.test.js`, `password.test.js`, `rate-limit.test.js` and the new file all pass;
no other suite regresses.

### 2.4 Frontend `maxlength` (UX only, server is the gate)

`public/login.html`:
- line 21 email input → add `maxlength="254"`
- line 25 password input → add `maxlength="128"` (keep existing `minlength="10"`)
- line 31 confirm input → add `maxlength="128"`

No change to `src/auth.js`; it already surfaces the server's `data.error`.

### 2.5 Docs

- `docs/authentication-and-users.md`: state the email cap (254) and that login enforces the same
  10–128 password policy as setup, rejected before hashing.
- `docs/security-audit.md`: add a line under input validation that oversized auth payloads are
  rejected pre-argon2.

### 2.6 Commit

Single commit on `security/login-hardening`:

```
Reject oversized email and password input on auth routes

Move the auth validation rules into lib/validation.js so login, setup,
register and password change share one policy. Login now caps the password
at 128 characters (it previously accepted any length and passed it to
argon2) and caps email at 254. Add boundary tests.
```

Do **not** stage the three unrelated untracked docs files.

## 3. Acceptance criteria for Step 1

1. A 250-char email and a 5,000-char password both get a 400 on `/api/auth/login` without
   touching argon2 or Postgres.
2. `/setup`, `/register`, `/password` reject the same oversized inputs with their existing
   messages (no message changes for legitimate input).
3. `npm test` green, including the new boundary file.
4. `public/login.html` inputs carry `maxlength`.
5. One commit, no unrelated files staged.

## 4. Risks

- **Message drift:** reusing `newPasswordRule()` must keep the exact strings
  `Password must be 10 to 128 characters` and `New password must be 10 to 128 characters`;
  `auth.test.js` asserts the former verbatim.
- **254-char email test fragility:** `isEmail()` may reject long local parts for reasons other
  than our cap. Handle per 2.2 note rather than weakening the cap.
- **Test DB availability** is the only likely blocker; report it rather than skipping.
