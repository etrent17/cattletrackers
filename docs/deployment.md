# Deployment

## Docker (recommended)

Requires Docker, Compose v2, and openssl.

```
./install.sh
```

The script does two things:

1. Creates `.env` with generated secrets if it does not exist. It never overwrites an existing `.env`: the database password is fixed into the volume on first start, so regenerating it would lock you out.
2. Runs `docker compose up -d --build`.

`Dockerfile`, `docker-compose.yml`, and `.dockerignore` are part of the repository. The script does not write them, so re-running it keeps local edits. Re-run it after `git pull` to rebuild and restart.

The stack is the app (Node 22) plus PostgreSQL 16 with a persistent `pgdata` volume. The default host port is 3036 from `APP_PORT` in `.env`.

### Local changes to the stack

Small changes can go straight into `docker-compose.yml`. To keep `git pull` free of conflicts, put them in `docker-compose.override.yml` instead: Compose loads it automatically, and it is gitignored.

The Docker build runs `npm ci`, which needs `package-lock.json` to match `package.json`. If you change dependencies, run `npm install` to update the lockfile before rebuilding.

### Changing settings

Edit `.env`, then run `docker compose up -d` (or `./install.sh`). Compose recreates the app container with the new values. For example, `DEMO_MODE=true` shows the "Try the live demo" button on the login page.

## Pre-built image (GitHub Packages)

GitHub Actions (`.github/workflows/docker-publish.yml`) builds the image, starts it against PostgreSQL and checks `/api/health` and the demo herd, then publishes it for `linux/amd64` and `linux/arm64`:

| Tag | Built from |
|---|---|
| `ghcr.io/etrent17/cattletrackers:dev` | the integration branch: every finished feature, before it reaches `main` |
| `ghcr.io/etrent17/cattletrackers:latest` | `main` |
| `ghcr.io/etrent17/cattletrackers:sha-<commit>` | that exact commit |

The same workflow builds the landing service image from the isolated `landing/` build context and publishes it under the same tags with a `-landing` suffix (`ghcr.io/etrent17/cattletrackers-landing:latest`, `:dev`, `:sha-<commit>`). Both images are smoke-tested in the workflow before publishing: the app against PostgreSQL (`/api/health`, demo herd) and the landing image (`/health` and the marketing page). The smoke tests use only throwaway, non-secret values.

To run it on a dev or test Docker host without the source, copy [`deploy/start.sh`](../deploy/start.sh) to the host (any folder) and run it:

```
./start.sh
```

On the first run it downloads `docker-compose.dev.yml` (if it isn't already next to the script), creates `.env` with generated secrets, picks a free host port (3036, or the next free one above it if something else is using it), starts the app and PostgreSQL, waits until the app answers, and prints its address. The chosen port is saved in `.env` as `APP_PORT`, so the address stays the same on later runs; if that port has been taken by something else in the meantime, it picks the next free one and tells you. Run it again to update to the newest image. `./start.sh stop` stops the stack (data is kept), `./start.sh status` shows the address, `./start.sh logs` follows the app's logs.

Keep `.env`: PostgreSQL fixes `DB_PASSWORD` into its volume on first start. Other settings for `.env`: `IMAGE_TAG=latest` to run the `main` build instead of `dev`, `DEMO_MODE=false` to hide the demo button, `APP_PORT` to choose the port yourself.

Without the script (for example in a Portainer-style stack), use [`deploy/docker-compose.dev.yml`](../deploy/docker-compose.dev.yml) directly and set `SESSION_SECRET`, `DB_PASSWORD` and, if 3036 is taken, `APP_PORT` yourself. The image needs that PostgreSQL service: `docker run` on the image alone stops with a message saying so.

Outside Docker (`npm start`), the app also looks for a free port: if `PORT` (default 3000) is taken it uses the next free one and logs which.

**Access.** New GitHub packages start private. Either the repository owner makes the package public (GitHub → the repository's Packages → `cattletrackers` → Package settings → Change visibility), or each person pulling signs in once with a personal access token that has the `read:packages` scope: `docker login ghcr.io -u <github-username>`. Repository collaborators can pull because the package inherits the repository's access.

## Split deployment: landing + app (active architecture)

The active deployment runs two Express services behind one Cloudflare Tunnel. **Caddy is not an active origin** — the `Caddyfile` in the repository root is kept for historical reference only, and no active Compose profile routes traffic through it:

```
Internet -> Cloudflare edge (TLS) -> Cloudflare Tunnel -> cloudflared
  landing + www hostnames -> http://landing:8080   (landing service)
  app hostname            -> http://app:3000       (main app)
```

- **landing** (`landing/`, image `cattletrackers-landing`): serves the marketing site, `GET /health`, the canonical www -> landing 301 redirect, and a fixed-destination `POST /api/contact` bridge. It receives no database, SMTP, or session credentials.
- **app** (repository root, image `cattletrackers`): owns authentication, all application APIs, contact-form validation, and email delivery.
- **PostgreSQL is private:** only the app joins the `app-db` network; landing and cloudflared cannot reach the database.
- Compose profiles: `docker-compose.yml` (local; loopback-only landing port), `docker-compose.staging.yml` (staging tunnel; no published host ports), `docker-compose.prod.yml` (production tunnel; no published host ports).

### Contact bridge contract

The landing service forwards exactly one route: `POST /api/contact`.

- The raw request body is forwarded byte-for-byte to the fixed destination (`CONTACT_BRIDGE_TARGET`, default `http://app:3000/api/contact` over the private `landing-app` network). The app owns all validation, honeypot checks, rate limiting, and SMTP delivery; the landing service contains no contact logic.
- The app's real response (status, body, content type) is returned to the browser unchanged. Bridge-level errors are explicit: 405 for non-POST methods, 413 for bodies over 32kb, 502 when the app is unreachable, 504 on timeout.
- `Origin` is preserved so the app's origin allowlist (`LANDING_DOMAIN` / `LANDING_WWW_DOMAIN`) keeps working. Cookies and `Authorization` headers are never forwarded.
- No other app route is reachable from the landing hostname: `/api/auth/*` and every other `/api/*` path returns 404 there.

### Client-IP trust contract

- The landing service does **not** trust client-supplied `X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`, or `Forwarded` headers: they are dropped. The bridge sets `X-Forwarded-For` to the immediate peer address (the tunnel connector).
- The app keeps `trust proxy 1` and treats the tunnel hop as its single trusted proxy.
- Consequence (current, unremediated): for bridged contact submissions the app's `req.ip` is the tunnel connector's address, not the visitor's. The real visitor IP, when Cloudflare provides it, arrives in `CF-Connecting-IP`, which nothing consumes yet. **Do not assume original-client IP propagation works until it has been verified with evidence** (steps below); until then, treat the contact rate limiter as potentially sharing one bucket across all visitors.

Verify from an external network (a machine on a different network than the server):

1. Record the real client address: `curl -s https://ifconfig.me; echo`.
2. Submit the contact form through the landing hostname (or `curl -X POST "$LANDING/api/contact" ...`).
3. On the server, read what the app saw: `docker compose logs app | grep "Contact form submission"`.
4. **Pass:** the logged client IP equals the external address from step 1. **Fail:** it is an internal address (`172.16.x.x`, `10.x.x.x`, `127.0.0.1`) or differs from the `cf-connecting-ip` value.
5. Forged-header test: repeat step 2 with `-H "X-Forwarded-For: 1.2.3.4"` and `-H "CF-Connecting-IP: 1.2.3.4"`. The logged IP must not change to the forged value.

Record the redacted commands and results (no tokens, passwords, cookies, or SMTP credentials). See `TUNNEL-VALIDATION-RUNBOOK.md` for the full staging procedure.

### Staging

Staging runs the same stack behind a **separate** Cloudflare Tunnel so it can be validated before any production DNS or route change.

1. Create a separate staging tunnel in Cloudflare Zero Trust and copy its token.
2. Create an untracked `.env.staging` (copy `.env.example`) holding `STAGING_CLOUDFLARE_TUNNEL_TOKEN`, the staging `LANDING_DOMAIN`, `LANDING_WWW_DOMAIN`, `APP_DOMAIN`, `APP_BASE_URL`, and SMTP credentials for the contact test. Never commit it; store secrets only in the untracked file or secret storage.
3. In the staging tunnel's Public Hostnames, set Type = HTTP and route the staging landing and www hostnames to `http://landing:8080` and the staging app hostname to `http://app:3000`.
4. Start the stack — this profile publishes no host ports:

   ```
   docker compose --env-file .env.staging \
     -f docker-compose.yml -f docker-compose.staging.yml up -d --build
   ```

5. Apply Cloudflare Access to the non-production hostnames per the repository's security requirements.
6. Validate per `TUNNEL-VALIDATION-RUNBOOK.md`: HTTPS, landing/www behavior, app health/login, contact behavior, and original-client IP propagation from a separate network, including the forged-header test.

### Deployment and rollback

**Before deploying** (staging or production):

1. Record the current known-good state: `docker compose ps`, the running image digests (`docker inspect --format '{{.Image}}' <container>`), and the `.env`/compose configuration in use (keep it safe; never commit it).
2. Tag the current images so they stay pullable as a known-good fallback, e.g. `docker tag ghcr.io/etrent17/cattletrackers:latest cattletrackers:rollback` (and the same for `cattletrackers-landing`), or note their digests.
3. Take a database backup: `scripts/backup.sh`.

**Deploy:** `git pull`, then `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build` (or the staging command above). Compose recreates only the containers whose configuration changed; the `pgdata` volume is untouched.

**Rollback (preserves data):**

- Never run `docker compose down -v` or delete the `pgdata` volume as part of a rollback — the database must survive.
- Redeploy the previous known-good image tags/digests and the previous `.env`/compose configuration, then `docker compose ... up -d` to recreate the containers.
- If the new version applied schema changes the old version cannot run against, restore the pre-deploy backup with `scripts/restore.sh` instead.
- Keep the old images, `.env`, and compose files from the known-good commit until staging is accepted; only then remove the rollback tags.

## Manual

1. Install Node 22 and PostgreSQL 16.
2. `npm ci`
3. Set the environment variables below, in the environment or in a `.env` file.
4. `npm start`

## Environment Variables

### Required (Application)
| Variable | Description | Example |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | `postgres://user:pass@db:5432/cattletrackers` |
| `SESSION_SECRET` | Session signing secret (32+ chars) | `openssl rand -base64 32` |

### Required (Database - used to build DATABASE_URL)
| Variable | Description | Default |
|---|---|---|
| `DB_USER` | PostgreSQL username | `cattletrackers` |
| `DB_NAME` | PostgreSQL database name | `cattletrackers` |
| `DB_PASSWORD` | PostgreSQL password (URL-safe) | `openssl rand -hex 24` |

Generate `DB_PASSWORD` with `openssl rand -hex 24`. Hex output is always URL-safe, so it can be pasted into `DATABASE_URL` or any connection string without escaping. Do **not** use `openssl rand -base64` for `DB_PASSWORD`: base64 can contain `+`, `/`, and `=`, which are reserved URL characters and break `DATABASE_URL` built by `docker-compose.yml`. Never expose the generated value in docs, logs, workflow output, or PR text.

### Application Settings
| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `3000` | Internal app port |
| `NODE_ENV` | No | `production` | Node environment |
| `DEMO_MODE` | No | `false` | Enable demo button |
| `ALLOW_OPEN_SIGNUP` | No | `false` | Allow public registration |

### HTTPS/Security (Enable ONLY behind HTTPS)
| Variable | Required | Default | Description |
|---|---|---|---|
| `COOKIE_SECURE` | No | `false` | Secure session cookies |
| `HSTS` | No | `false` | Enable HSTS header |
| `HSTS_MAX_AGE` | No | `31536000` | HSTS max age (seconds) |

### Docker Compose Settings
| Variable | Required | Default | Description |
|---|---|---|---|
| `APP_PORT` | No | `3036` | Host port (local dev only) |
| `APP_BIND` | No | `0.0.0.0` | Host bind address (local dev only) |

### Cloudflare Tunnel (Production)
| Variable | Required | Description |
|---|---|---|
| `CLOUDFLARE_TUNNEL_TOKEN` | Yes (prod) | Tunnel token from Cloudflare Zero Trust |

### Production Domains (for Cloudflare Tunnel)
| Variable | Required | Default | Description |
|---|---|---|---|
| `LANDING_DOMAIN` | Yes | `example.com` | Public landing domain |
| `LANDING_WWW_DOMAIN` | Yes | `www.example.com` | WWW redirect domain |
| `APP_DOMAIN` | Yes | `app.example.com` | Authenticated app domain |

### Backup Settings
| Variable | Required | Default | Description |
|---|---|---|---|
| `BACKUP_KEEP` | No | `14` | Number of backups to retain |
| `BACKUP_DIR` | No | `./backups` | Backup directory path |

## HTTPS

The app and landing services speak plain HTTP. TLS is terminated at the Cloudflare edge.

### Cloudflare Tunnel (recommended)

Traffic is routed through a Cloudflare Tunnel. The tunnel connector (running in a container or on the host) connects to Cloudflare and exposes the services:

1. **Landing/WWW:** Cloudflare Public Hostname `example.com` (and `www.example.com` via redirect) points to `http://landing:8080`.
2. **App:** Cloudflare Public Hostname `app.example.com` points to `http://app:3000`.

The services are not reachable from the public internet except through the tunnel.

### Important: Security and Trust

- **TLS Termination:** Since TLS terminates at the Cloudflare edge, the connection from Cloudflare to your tunnel connector is encrypted. The connection from the connector to your containers is plain HTTP.
- **Client-IP Trust:** The tunnel connector sets `X-Forwarded-For` to its own address (the connector itself). The app uses `trust proxy 1` to correctly identify the tunnel as the single trusted proxy.
- **Secure Cookies:** Even though the internal connection is HTTP, the app knows it is behind a secure edge because Cloudflare sets the `X-Forwarded-Proto: https` header. The app uses this to send `Secure` cookies.
- **HSTS:** HSTS is managed by Cloudflare, not by the local services.

## Health checks

`GET /api/health` runs `SELECT 1` against PostgreSQL:

- `200 {"status":"healthy","database":"up"}` when the database answers
- `503 {"status":"unhealthy","database":"down"}` when it is unreachable or does not answer within 3 seconds

In Compose, the db service is checked with `pg_isready` and the app with `/api/health`. The app starts only once the database is healthy. `docker compose ps` shows each service's health. Docker does not restart an unhealthy container by itself, so use the health endpoint for external monitoring (an uptime checker, for example) as well.

If the database is unreachable when the app starts, the app exits and Compose restarts it until the database is back. If the database goes away while the app is running, the app keeps running, `/api/health` returns 503, and requests that need the database fail until it comes back.

## Backups

`scripts/backup.sh` writes a compressed `pg_dump` (custom format) to `./backups/cattle-<UTC timestamp>.dump` and keeps the newest 14 (`BACKUP_KEEP`; `0` keeps all). Backups contain password hashes and all herd data, so they are created readable only by their owner.

- **Docker:** run `scripts/backup.sh`. It runs `pg_dump` inside the db container, so you do not need PostgreSQL tools on the host.
- **Manual install:** run `DATABASE_URL=postgres://... scripts/backup.sh`. Your local `pg_dump` must be the same major version as the server or newer.

Pass a directory to write somewhere else: `scripts/backup.sh /mnt/nas/cattle`

Run it daily with cron (`crontab -e`):

```
15 2 * * * cd /opt/cattletrackers && scripts/backup.sh >> backups/backup.log 2>&1
```

A backup on the same disk does not survive a disk failure. Copy `./backups` to another machine or to cloud storage as well.

## Restore

`scripts/restore.sh <file>` replaces all data in the target database with the backup. It asks for confirmation; pass `--yes` to skip the prompt. It runs in a single transaction, so a failed restore leaves the database unchanged.

**Docker, same server:**

```
scripts/restore.sh backups/cattle-20261121T021500Z.dump
```

The script stops the app container, restores into the db service, and starts the app again. Existing sessions in the backup stay valid; everyone else signs in again.

**Docker, new server (disaster recovery):**

1. Clone the repository and copy over your old `.env`. If you lost it, a new one from `install.sh` works too: accounts and data come from the backup, and only active sessions are lost.
2. `./install.sh`, which starts an empty database.
3. `scripts/restore.sh <file>`
4. Sign in with an account from the backup.

**Manual install, or a fresh database:**

```
createdb cattle_restored
DATABASE_URL=postgres://user:pass@host:5432/cattle_restored scripts/restore.sh <file>
```

Stop any app using the target database first, then point `DATABASE_URL` at the restored database and start the app.

Without the script, the equivalent command is:

```
pg_restore --clean --if-exists --no-owner --no-acl --single-transaction --exit-on-error -d "$DATABASE_URL" <file>
```

Test a restore into a scratch database now and then. A backup you have never restored is not a backup you can count on.

## Operations

- Logs: `docker compose logs -f`
- Status and health: `docker compose ps`
- Update: `git pull && ./install.sh`
- The server shuts down cleanly on SIGTERM and SIGINT
```