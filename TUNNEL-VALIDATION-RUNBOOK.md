# Host-Managed Tunnel Validation — VPS Runbook

This runbook validates the split Express stack while the tunnel daemon and its
provider configuration remain on the VPS, outside this repository. It uses a
staging stack with separate loopback ports and real staging hostnames.

## Prerequisites

- Docker Engine and Docker Compose v2 on the VPS.
- A host-managed tunnel service already configured to reach local origins.
- Staging landing, www, and app hostnames.
- SMTP credentials for testing contact delivery.
- Access to the VPS and a separate external network for client-IP checks.

## 1. Configure staging

Create an untracked `.env.staging` from `.env.example`. Set:

| Setting | Staging value |
|---|---|
| `APP_BIND` | `127.0.0.1` |
| `APP_PORT` | `3100` |
| `LANDING_PORT` | `8100` |
| `LANDING_DOMAIN` | Your staging landing hostname |
| `LANDING_WWW_DOMAIN` | Your staging www hostname |
| `APP_BASE_URL` | The public HTTPS origin for the staging app |
| `SESSION_SECRET` | Generate with `openssl rand -base64 32` |
| `DB_PASSWORD` | Generate with `openssl rand -hex 24` |

Add SMTP settings for the contact-form test. Keep the file private and do not
print or commit it.

Configure the host-managed tunnel outside the repository with these origins:

| Public host | Local origin |
|---|---|
| Staging landing and www | `http://127.0.0.1:8100` |
| Staging app | `http://127.0.0.1:3100` |

The tunnel daemon, its credentials, and provider-specific route settings are
not part of the Compose project.

## 2. Start and inspect the stack

```sh
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml config --quiet
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml up -d --build
docker compose --env-file .env.staging \
  -f docker-compose.yml -f docker-compose.staging.yml ps
```

Check local origins from the VPS:

```sh
curl -fsS http://127.0.0.1:8100/health
curl -fsS http://127.0.0.1:3100/api/health
```

Then check each public HTTPS hostname from a separate network:

- Landing page and static assets load.
- The www hostname redirects to the canonical landing hostname.
- The app login page loads and secure session cookies are set.
- Contact form validation and delivery work.
- No app auth/API routes are reachable through the landing hostname.

## 3. Verify client-IP behavior

The contact bridge drops client-supplied forwarding headers and supplies the
immediate peer address to the app. Do not assume the original visitor address
survives the external edge and host tunnel.

From a separate network, record the public client IP, submit the contact form,
and inspect the app log for the logged client address. Repeat with forged
forwarding headers. The app must not accept a forged value. Record the observed
behavior and decide whether the rate limiter's current keying is acceptable.

Also verify the rate-limiter bucket: a request with a forged
`X-Forwarded-For` sent **through** the tunnel must not change the app's
rate-limiter bucket (the tunnel overwrites `X-Forwarded-For`). Note that a
request sent **directly to the published app port** would change the bucket
under `TRUST_PROXY=1`, which is why the port must never be exposed beyond
loopback; if it ever becomes reachable, set `TRUST_PROXY=0`.

## 4. Evidence and rollback

Record the Compose service status, HTTP results, and client-IP test outcome.
Redact hostnames if needed, and never include secrets, cookies, SMTP credentials,
contact bodies, or complete environment files.

Before production deployment, record image IDs/digests, back up PostgreSQL
with `scripts/backup.sh`, preserve the current environment and Compose files,
and rehearse rollback. Never delete the `pgdata` volume as part of rollback.
