# Landing service (Prompt 4.1)

Dedicated Express image that replaces the Caddy-served marketing site. The
main Node/Express app remains the owner of contact validation, SMTP delivery,
authentication, application APIs, and the app UI.

## What it serves

| Route | Behavior |
|---|---|
| `GET /`, `GET /index.html` | Marketing page (copy of `site/index.html`) with the app CTA URLs injected from the validated `APP_BASE_URL` setting |
| `GET /landing.js`, `GET /styles.css` | Marketing assets (copies of `site/`) |
| `GET /health` | Container health check (`{"status":"ok"}`, no database involved). Registered before the host allowlist so health checks that connect by IP keep working; it returns a fixed body and reveals no host-dependent content |
| `POST /api/contact` | Fixed-destination bridge to the app's contact route (the only proxied route) |
| `www` hostname | 301 to `https://<LANDING_DOMAIN>` preserving path and query |
| anything else | 404; non-POST on `/api/contact` is 405; unknown `Host` is 403 |

The authenticated app UI (`login.html`, `login.css`, `service-worker.js`) is
deliberately **not** part of this image.

## Configuration (all non-secret)

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `LANDING_DOMAIN` | yes | — | Canonical landing hostname, e.g. `example.com` |
| `LANDING_WWW_DOMAIN` | yes | — | www hostname that redirects to the canonical one |
| `APP_BASE_URL` | yes | — | Public origin of the app, e.g. `https://app.example.com`. Validated: absolute http(s) URL, no path/query/fragment/credentials. Used to build the CTA links and the default bridge target |
| `CONTACT_BRIDGE_TARGET` | no | `APP_BASE_URL` + `/api/contact` | Fixed contact destination |
| `BODY_LIMIT` | no | `32kb` | Max bridged request body size (stricter than the app's 100kb; the contact form is far smaller) |
| `BRIDGE_TIMEOUT_MS` | no | `30000` | Upstream timeout for the bridge (504 on expiry) |
| `PORT` | no | `3000` | Listen port |

The service receives **no** database, SMTP, or session credentials, and it
never serves or proxies app authentication routes.

## Security headers

The exact Prompt 2.11 landing policy that Caddy used to set (see the
`Caddyfile` `example.com` block) is applied by this service via Helmet plus
one manual header, on every response including bridged `/api/contact` ones
(Caddy achieved the same single copy with `header_down`):

- `Content-Security-Policy` (no `unsafe-inline` for scripts; `unsafe-inline`
  for styles is kept because `index.html` still has inline `<style>` blocks)
- `Referrer-Policy: strict-origin-when-cross-origin`
- `X-Content-Type-Options: nosniff`
- `Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=()`
- `X-Frame-Options: DENY`

HSTS is intentionally absent: TLS terminates at the external edge, which sets HSTS
(same reasoning as the Caddyfile).

## Host handling and the www redirect

- Only `LANDING_DOMAIN` and `LANDING_WWW_DOMAIN` are served (case-insensitive,
  optional port suffix tolerated). Any other `Host` gets 403.
- The www redirect target is built **only** from the configured canonical
  domain — never from the request `Host`, `X-Forwarded-Host`, or `Forwarded`
  headers — so a forged header cannot redirect visitors to an attacker host.
- App CTA links are built from the validated `APP_BASE_URL` setting, never
  from the request.

## Client-IP forwarding contract

The landing service is reached through the tunnel process managed on the VPS, outside this repository. It does
**not** trust client-supplied `X-Forwarded-For`, `X-Real-IP`,
`CF-Connecting-IP`, or `Forwarded` headers: those are dropped, and the bridge
sets `X-Forwarded-For` to the immediate peer address (the tunnel connector),
matching the current Caddy behavior (`X-Forwarded-For {remote}`). The app
keeps `trust proxy 1`. Cookies and `Authorization` headers are never
forwarded; `Origin` is preserved so the app's contact origin check keeps
working.

**Current state (Prompt 4.2 merged):** the bridge preserves this behavior —
for bridged contact submissions the app's rate limiting sees the tunnel
connector's address, not the visitor's. If real visitor IPs are needed later,
the trust boundary must be the tunnel network. Recommended options, in order
of preference:

1. Route the app hostname directly through the tunnel (already the Phase 4
   target) and let the app read `CF-Connecting-IP` from the tunnel hop, or
2. Have the landing service accept `CF-Connecting-IP` only when the immediate
   peer is an allowlisted host-tunnel address (new config, e.g.
   `TRUSTED_PROXY_IPS`), and document the change here.

Do not claim IP propagation passes without evidence; verify per
`docs/deployment.md` ("Client-IP trust contract") and
`TUNNEL-VALIDATION-RUNBOOK.md` (6.7/6.8).

## Assets

`landing/public/` contains **copies** of `site/index.html`, `site/landing.js`,
and `site/styles.css` (the image context is limited to landing files). No
active Compose profile serves `site/` through Caddy anymore. `index.html` in
the landing copy has its hardcoded
`https://app.example.com/login.html` URLs rewritten to the
`__APP_BASE_URL__` placeholder, which `server.js` replaces at request time.

After any change to the marketing site, re-run:

```
./landing/sync-assets.sh
```

## Build, run, test

```
# Tests (no database needed)
cd landing && npm ci && npm test

# Image (context is landing/ only)
docker build -t cattletrackers-landing landing/

# Run locally
LANDING_DOMAIN=example.com LANDING_WWW_DOMAIN=www.example.com \
APP_BASE_URL=https://app.example.com node landing/server.js
```

Compose integration (least-privilege networks, tunnel routing, health checks)
landed in Prompt 4.2: see `docker-compose.yml` and the staging/production
profiles. The active deployment routes the host-managed tunnel to loopback port `8080` (landing
and www) and -> `app:3000` (app); Caddy is not an active origin.
