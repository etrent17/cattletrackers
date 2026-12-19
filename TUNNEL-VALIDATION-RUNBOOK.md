# Cloudflare Tunnel Validation — VPS Runbook (Phase 4)

Commands to validate the **split Express deployment** (Prompt 4.3) against a
staging stack behind a Cloudflare Tunnel: `.env.staging` +
`docker-compose.yml` + `docker-compose.staging.yml`.

> **Architecture.** Cloudflare Tunnel routes the landing/www hostnames to
> `http://landing:8080` and the app hostname to `http://app:3000`. PostgreSQL
> is private (only the app can reach it). **Caddy is not an active origin** —
> there is no Caddyfile in this flow.

> **Domain placeholders.** Replace the example staging domains below with your
> real staging domains in the places that must agree:
> 1. `.env.staging` (`LANDING_DOMAIN`, `LANDING_WWW_DOMAIN`, `APP_DOMAIN`,
>    `APP_BASE_URL`),
> 2. the Cloudflare Tunnel **Public Hostnames** (step 1 below).
>
> The `curl` tests below use shell variables, so set them once and they follow.
>
> **Secrets.** The tunnel token, passwords, SMTP credentials, and session
> cookies live only in the untracked `.env.staging`. Never paste them into
> docs, issues, PRs, or workflow output. Record redacted commands and results.

---

## 0. Prerequisites

- VPS with Docker + Compose v2: `docker compose version` works.
- A domain whose DNS is on Cloudflare, with staging subdomains delegated to it.
- A Cloudflare account (Zero Trust) with a **staging** tunnel (separate from
  any production tunnel).
- SMTP credentials for the contact-form test (a submission only returns
  `success:true` if the email actually sends).
- The repository on `main` (or the branch carrying the Phase 4 work).

The tunnel is **outbound-only** (cloudflared dials out to Cloudflare), so no
inbound firewall ports are needed on the VPS for the staging stack. The
staging profile publishes **no host ports** for app, landing, or db.

---

## 1. One-time: create the Cloudflare Tunnel (dashboard, not commands)

1. Zero Trust → **Networks → Tunnels → Create a tunnel** → connector
   **cloudflared** → name it (e.g. `cattletrackers-staging`).
2. Copy the **tunnel token** (you'll paste it into `.env.staging` in step 3).
3. In the tunnel's **Public Hostnames** tab, add each hostname with
   **Type = HTTP** and **URL = `http://<service_name>:<port>`**:
   - `staging.example.com`        (landing) -> `http://landing:8080`
   - `www.staging.example.com`    (redirects to landing) -> `http://landing:8080`
   - `app-staging.example.com`    (application) -> `http://app:3000`

Cloudflare forwards the original `Host` header, so the landing service's
host allowlist and canonical www redirect work correctly.

Apply **Cloudflare Access** to the non-production hostnames per the
repository's security requirements.

---

## 2. On the VPS: get the code

```bash
git clone https://github.com/etrent17/cattletrackers.git   # or: cd into an existing checkout
cd cattletrackers
git checkout main
git pull
```

---

## 3. Configure `.env.staging`

```bash
cp .env.example .env.staging

# Generate the two required secrets and paste them into .env.staging:
openssl rand -base64 32    # -> SESSION_SECRET
openssl rand -hex 24       # -> DB_PASSWORD (hex is URL-safe; base64 is not)
```

Edit `.env.staging` and fill in:

| Key | Value |
|---|---|
| `SESSION_SECRET` | output of `openssl rand -base64 32` |
| `DB_PASSWORD` | output of `openssl rand -hex 24` |
| `STAGING_CLOUDFLARE_TUNNEL_TOKEN` | the token from step 1 |
| `LANDING_DOMAIN` | your landing domain (e.g. `staging.yourdomain.com`) |
| `LANDING_WWW_DOMAIN` | your www domain (e.g. `www.staging.yourdomain.com`) |
| `APP_DOMAIN` | your app domain (e.g. `app-staging.yourdomain.com`) |
| `APP_BASE_URL` | `https://<app domain>` (used for the landing-page CTA links) |
| `CONTACT_SMTP_*` | real SMTP host/user/pass (needed for the contact test) |

`COOKIE_SECURE=true`, `HSTS=true`, `HSTS_MAX_AGE=300`, and `DEMO_MODE=true`
are already set by `docker-compose.staging.yml` — leave them.

Keep `.env.staging` untracked (`.gitignore` covers `.env*` variants; verify
with `git status` before any commit).

---

## 4. Deploy

```bash
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml up -d --build
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml ps
```

All four services (`app`, `db`, `landing`, `cloudflared`) should come up;
`app`, `db`, and `landing` should reach `healthy`. No host ports are
published in this profile.

---

## 5. Confirm the tunnel registered

```bash
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml logs cloudflared \
  | grep -iE "registered|connection"
```

You want a line like `Registered tunnel connection`. If it keeps retrying, the
token is wrong or the tunnel doesn't exist yet.

---

## 6. Validation tests

Set your domains once (use your real values):

```bash
export LANDING="https://staging.yourdomain.com"
export APP="https://app-staging.yourdomain.com"
export WWW="https://www.staging.yourdomain.com"
```

### 6.1 HTTPS works + landing is NOT blocked by auth

```bash
curl -sI "$LANDING/" | head -1                      # expect: HTTP/2 200
curl -s  "$LANDING/" | grep -o "<title>[^<]*"       # expect: Cattle Trackers - Smart Livestock Management
curl -s  "$LANDING/health"                          # expect: {"status":"ok"}  (landing service health)
```

A `200` (not a redirect to a login page) proves the landing hostname is served
without authentication.

### 6.2 www redirect (and no redirect loop)

```bash
curl -sI "$WWW/" | grep -iE "^HTTP|^location"       # expect: 301 -> https://staging.yourdomain.com/
curl -sL "$WWW/" -o /dev/null -w "%{url_effective}\n"   # should settle on the landing URL, not loop
```

### 6.3 App health + auth status

```bash
curl -s "$APP/api/health"        # expect: {"status":"healthy","database":"up"}
curl -s "$APP/api/auth/status"   # fresh install: {"setupRequired":true,...,"authenticated":false}
```

### 6.4 Create the first admin, then log in and check the Secure cookie
A fresh database has no users, so create the admin via `/api/auth/setup`
(password must be 10–128 chars):

```bash
curl -s -X POST "$APP/api/auth/setup" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@yourdomain.com","password":"change-me-1234"}'
```

Now log in and inspect the `Set-Cookie` header. The staging profile sets
`COOKIE_SECURE=true`, so it must carry `Secure` (and `HttpOnly`):

```bash
curl -sv -X POST "$APP/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@yourdomain.com","password":"change-me-1234"}' 2>&1 \
  | grep -i "set-cookie"
# expect something like:
# set-cookie: connect.sid=s%3A...; HttpOnly; Secure; SameSite=Lax; Path=/
```

If `Secure` is missing, `COOKIE_SECURE` didn't reach the app. Do not record
the cookie value in any notes.

### 6.5 Demo flow (app domain — `DEMO_MODE=true`)

```bash
curl -s -X POST "$APP/api/auth/demo" \
  -H "Content-Type: application/json" -d '{}'
# expect 201 {"user":{...}}  (or a demoExpired message if a demo already ran)
```

> Note: run the demo against `$APP`, not `$LANDING`. The landing hostname only
> bridges `POST /api/contact`; `/api/auth/*` is not served there (404 by
> design), so the landing page's demo button/stats degrade gracefully.

### 6.6 Contact form (landing origin) — bridge + app-owned delivery

```bash
# Valid submission: the app's real response comes back through the bridge.
curl -s -X POST "$LANDING/api/contact" \
  -H "Content-Type: application/json" \
  -H "Origin: $LANDING" \
  -d '{"name":"VPS Test","email":"vps-test@example.com","message":"staging validation"}'
# expect: {"success":true,"message":"Thank you for your interest!..."}

# Method restriction: only POST is bridged.
curl -s -o /dev/null -w "%{http_code}\n" "$LANDING/api/contact"   # expect: 405

# App-owned validation comes back through the bridge unchanged.
curl -s -X POST "$LANDING/api/contact" \
  -H "Content-Type: application/json" \
  -H "Origin: $LANDING" \
  -d '{"name":"","email":"not-an-email"}'
# expect: 400 with the app's validation error JSON
```

Requires working SMTP for the success case. A `500` means the email failed to
send; a `403` with `INVALID_ORIGIN` means `LANDING_DOMAIN` in `.env.staging`
doesn't match `$LANDING`.

### 6.7 Original-client IP propagation  ← verify, do not assume

Do this **from a machine on a different network than the VPS** (e.g. your
laptop), so the request carries a real external client IP:

```bash
# On your laptop:
curl -s https://ifconfig.me; echo          # note this public IP

curl -s -X POST "$LANDING/api/contact" \
  -H "Content-Type: application/json" \
  -H "Origin: $LANDING" \
  -d '{"name":"IP Test","email":"ip-test@example.com","message":"ip propagation check"}'
```

Then on the VPS, read what the app saw (the contact route logs this on every
submission, before it tries to send email):

```bash
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml logs app \
  | grep "Contact form submission"
# Contact form submission - Client IP: <req.ip> Headers: <x-forwarded-for> <cf-connecting-ip>
```

**Pass:** `Client IP` (i.e. `req.ip`) equals your laptop's public IP and
matches the `cf-connecting-ip` value.
**Fail:** `Client IP` is an internal address (`172.16.x.x`, `10.x.x.x`,
`127.0.0.1`) or differs from `cf-connecting-ip`.

> ⚠️ **Expected current behavior — do not claim this passes without evidence.**
> Under the Phase 4 trust contract, the landing bridge drops client-supplied
> forwarding headers and sets `X-Forwarded-For` to the immediate peer (the
> tunnel connector). The app keeps `trust proxy 1`, so for **bridged contact
> submissions** `req.ip` is expected to be the tunnel connector's address, not
> the visitor's — the real visitor IP arrives in `CF-Connecting-IP`, which the
> app does not consume yet. If the test above shows the connector's address,
> that is the documented current state (a specific blocker), not a flaky
> result. Requests that hit the **app hostname directly** (not through the
> landing bridge) follow the same `trust proxy 1` contract; record what you
> observe there too. Any fix (e.g. consuming `CF-Connecting-IP` behind an
> allowlisted tunnel hop) is a separate change with its own re-test.

### 6.8 Forged forwarding headers

Repeat 6.7 with forged headers; the observed client address must not change to
the forged value:

```bash
curl -s -X POST "$LANDING/api/contact" \
  -H "Content-Type: application/json" \
  -H "Origin: $LANDING" \
  -H "X-Forwarded-For: 1.2.3.4" \
  -H "CF-Connecting-IP: 1.2.3.4" \
  -d '{"name":"Forge Test","email":"forge-test@example.com","message":"forged header check"}'
```

Then re-check the app log line from 6.7: the client IP must be the same as
without the forged headers (and must **not** be `1.2.3.4`).

### 6.9 Logs are clean

```bash
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml logs --tail=200 \
  | grep -iE "error|fail|panic" && echo "REVIEW ABOVE" || echo "PASS: clean logs"
```

Also confirm the logs contain no secrets and no contact-form bodies
(names/emails/messages from the tests above should not appear):

```bash
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml logs --tail=200 \
  | grep -iE "vps-test@example.com|ip-test@example.com|forge-test@example.com|password|secret|token" \
  && echo "REVIEW ABOVE" || echo "PASS: no secrets or contact bodies in logs"
```

(Duplicate-key / constraint errors from tests exercising error paths are normal;
anything else is worth a look.)

---

## 7. Record results

Write down, for each check: the redacted command and the observed result
(pass/fail plus the relevant non-secret output). Do not include tunnel tokens,
passwords, session cookies, SMTP credentials, or full `.env` output. A failed
check is acceptable only with a specific documented blocker and evidence.

---

## 8. Tear down (optional)

```bash
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml down
```

Add `-v` only if you want to delete the database volume too — never as part of
a rollback or when data must be preserved.

---

## Notes / follow-ups

- **Landing proxy scope:** by design the landing hostname bridges only
  `POST /api/contact`. The landing page's demo button and public-stats calls
  404 there; they work on the app domain.
- **Client-IP trust boundary:** resolving the 6.7/6.8 findings (if they show
  the connector address) is a separate change — options are listed in
  `landing/README.md` ("Client-IP forwarding contract").
- **Prod vs staging:** production uses `docker-compose.prod.yml` with a
  separate production tunnel token and the same Public Hostname routing
  (`landing:8080` / `app:3000`). Production cutover requires a separate
  explicit owner decision; this runbook does not authorize it.
- **Rollback:** see `docs/deployment.md` ("Deployment and rollback") — the
  `pgdata` volume survives image/config rollbacks, and the previous
  known-good images and `.env` stay available until staging is accepted.