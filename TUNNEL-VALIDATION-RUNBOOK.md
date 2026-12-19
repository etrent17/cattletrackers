# Cloudflare Tunnel Validation — VPS Runbook (Prompt 3.3)

Commands to finish the staging tunnel validation on your VPS. This exercises the
Prompt 3.3 acceptance criteria against the **staging** stack
(`.env.staging` + `docker-compose.staging.yml`).

> **Domain placeholders.** The repo ships `staging.example.com` /
> `app-staging.example.com`. Replace them with your real staging domains in
> **three places that must agree**:
> 1. `.env.staging` (`LANDING_DOMAIN`, `LANDING_WWW_DOMAIN`, `APP_DOMAIN`),
> 2. the Cloudflare Tunnel **Public Hostnames** (step 1 below).
>
> The `curl` tests below use shell variables, so set them once and they follow.

---

## 0. Prerequisites

- VPS with Docker + Compose v2: `docker compose version` works.
- A domain whose DNS is on Cloudflare, with staging subdomains delegated to it.
- A Cloudflare account (Zero Trust) to create the tunnel.
- SMTP credentials for the contact-form test (a submission only returns
  `success:true` if the email actually sends).
- The repo on the branch that carries the staging files:
  `prompt/3.1-local-validation`.

The tunnel is **outbound-only** (cloudflared dials out to Cloudflare), so no
inbound firewall ports are needed on the VPS for the staging stack.

---

## 1. One-time: create the Cloudflare Tunnel (dashboard, not commands)

1. Zero Trust → **Networks → Tunnels → Create a tunnel** → connector
   **cloudflared** → name it (e.g. `cattletrackers-staging`).
2. Copy the **tunnel token** (you'll paste it into `.env` in step 3).
3. In the tunnel's **Public Hostnames** tab, add each hostname with
   **Type = HTTP** and **URL = `http://<service_name>:<port>`**:
   - `staging.example.com`        (landing) -> `http://landing:8080`
   - `www.staging.example.com`    (redirects to landing) -> `http://landing:8080`
   - `app-staging.example.com`    (application) -> `http://app:3000`

The tunnel connector (running in a container) connects to the services via the
Compose network. Cloudflare forwards the original `Host` header, so the
services' internal routing (e.g. the landing service's canonical redirect) works correctly.

---

## 2. On the VPS: get the code

```bash
git clone https://github.com/etrent17/cattletrackers.git   # or: cd into an existing checkout
cd cattletrackers
git checkout prompt/3.1-local-validation
git pull
```

---

## 3. Configure `.env`

```bash
cp .env.staging .env

# Generate the two required secrets and paste them into .env:
openssl rand -base64 32    # -> SESSION_SECRET
openssl rand -base64 24    # -> DB_PASSWORD
```

Edit `.env` and fill in:

| Key | Value |
|---|---|
| `SESSION_SECRET` | output of `openssl rand -base64 32` |
| `DB_PASSWORD` | output of `openssl rand -base64 24` |
| `STAGING_CLOUDFLARE_TUNNEL_TOKEN` | the token from step 1 |
| `LANDING_DOMAIN` | your landing domain (e.g. `staging.yourdomain.com`) |
| `LANDING_WWW_DOMAIN` | your www domain (e.g. `www.staging.yourdomain.com`) |
| `APP_DOMAIN` | your app domain (e.g. `app-staging.yourdomain.com`) |
| `CONTACT_SMTP_*` | real SMTP host/user/pass (needed for the contact test) |

`COOKIE_SECURE=true`, `HSTS=true`, `HSTS_MAX_AGE=300`, `DEMO_MODE=true`, and
`APP_BIND=127.0.0.1` are already set in `.env.staging` — leave them.

Also make sure `Caddyfile.staging` site addresses match your domains
(`http://<landing>`, `http://www.<landing>`, `http://<app>`).

---

## 4. Deploy

```bash
docker compose -f docker-compose.yml -f docker-compose.staging.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.staging.yml ps
```

All four services (`app`, `db`, `caddy`, `cloudflared`) should come up; `app`
and `db` should reach `healthy`.

---

## 5. Confirm the tunnel registered

```bash
docker compose -f docker-compose.yml -f docker-compose.staging.yml logs cloudflared \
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
curl -s  "$LANDING/health"                          # expect: OK   (Caddy's own health)
```

A `200` (not a redirect to a login page) proves the landing hostname is served
without authentication.

### 6.2 www redirect (and no redirect loop)

```bash
curl -sI "$WWW/" | grep -iE "^HTTP|^location"       # expect: 301/308 -> https://staging.yourdomain.com/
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

Now log in and inspect the `Set-Cookie` header. With `COOKIE_SECURE=true` it
must carry `Secure` (and `HttpOnly`):

```bash
curl -sv -X POST "$APP/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@yourdomain.com","password":"change-me-1234"}' 2>&1 \
  | grep -i "set-cookie"
# expect something like:
# set-cookie: connect.sid=s%3A...; HttpOnly; Secure; SameSite=Lax; Path=/
```

If `Secure` is missing, `COOKIE_SECURE` didn't reach the app.

### 6.5 Demo flow (app domain — `DEMO_MODE=true`)

```bash
curl -s -X POST "$APP/api/auth/demo" \
  -H "Content-Type: application/json" -d '{}'
# expect 201 {"user":{...}}  (or a demoExpired message if a demo already ran)
```

> Note: run the demo against `$APP`, not `$LANDING`. The landing hostname only
> proxies `/api/contact`; `/api/auth/*` is not routed there, so the landing
> page's demo button/stats will 404 by design (the page degrades gracefully).

### 6.6 Contact form (landing origin)

```bash
curl -s -X POST "$LANDING/api/contact" \
  -H "Content-Type: application/json" \
  -H "Origin: $LANDING" \
  -d '{"name":"VPS Test","email":"vps-test@example.com","website":"\"}'
# expect: {"success":true,"message":"Thank you for your interest!..."}
```

Requires working SMTP. A `500` means the email failed to send; a `403` with
`INVALID_ORIGIN` means `LANDING_DOMAIN` in `.env` doesn't match `$LANDING`.

### 6.7 Original-client IP propagation  ← the key Prompt 3.3 check

Do this **from a machine on a different network than the VPS** (e.g. your
laptop), so the request carries a real external client IP:

```bash
# On your laptop:
curl -s https://ifconfig.me; echo          # note this public IP

curl -s -X POST "$LANDING/api/contact" \
  -H "Content-Type: application/json" \
  -H "Origin: $LANDING" \
  -d '{"name":"IP Test","email":"ip-test@example.com","website":"\"}'
```

Then on the VPS, read what the app saw (the contact route logs this on every
submission, before it tries to send email):

```bash
docker compose -f docker-compose.yml -f docker-compose.staging.yml logs app \
  | grep "Contact form submission"
# Contact form submission - Client IP: <req.ip> Headers: <x-forwarded-for> <cf-connecting-ip>
```

**Pass:** `Client IP` (i.e. `req.ip`) equals your laptop's public IP and
matches the `cf-connecting-ip` value.
**Fail:** `Client IP` is an internal address (`172.16.x.x`, `10.x.x.x`,
`127.0.0.1`) or differs from `cf-connecting-ip`.

> ⚠️ **Known risk to confirm here.** The tunnel connector sets
> `X-Forwarded-For` to its own address, which behind the tunnel is
> cloudflared's address rather than the visitor's. The real client IP arrives in
> `CF-Connecting-IP`, which the app must be configured to read. If this test
> fails, the fix is to ensure the app (or the tunnel connector) correctly
> uses `CF-Connecting-IP` as the client IP (and confirm with a re-test) — see
> the note at the bottom.

### 6.8 Logs are clean

```bash
docker compose -f docker-compose.yml -f docker-compose.staging.yml logs --tail=200 \
  | grep -iE "error|fail|panic" && echo "REVIEW ABOVE" || echo "PASS: clean logs"
```

(Duplicate-key / constraint errors from tests exercising error paths are normal;
anything else is worth a look.)

---

## 7. Tear down (optional)

```bash
docker compose -f docker-compose.yml -f docker-compose.staging.yml down
```

Add `-v` only if you want to delete the database volume too.

---

## Notes / follow-ups

- **If 6.7 fails (IP propagation):** the intended fix is for the services to
  read the `CF-Connecting-IP` header. The landing service already uses
  `req.socket.remoteAddress` (which is the tunnel connector's IP). If the
  connector is configured to pass the client IP via `X-Forwarded-For`, the app
  must be updated to trust that header. Confirm with a re-run of 6.7 before
  merging. This also matters because the contact **rate limiter** keys on
  `req.ip` — a wrong IP means all visitors share one 10/hour bucket.
- **Landing proxy scope:** by design the landing hostname proxies only
  `/api/contact`. The landing page's demo button and public-stats calls 404
  there; they work on the app domain.
- **Prod vs staging:** production `docker-compose.prod.yml` additionally
  publishes Caddy `80/443` on the host (staging publishes none). If
  that's not intentional for a tunnel-only setup, it allows bypassing
  Cloudflare — worth a decision before Prompt 3.4 (production cutover).
- Once staging passes, Prompt 3.3's production variant is the same flow with
  `docker-compose.prod.yml` + a production tunnel token (no Caddyfile needed).
```