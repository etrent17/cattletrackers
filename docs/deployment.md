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

Edit `.env`, then run `docker compose up -d` (or `./install.sh`). Compose recreates the app container with the new values. For example, `DEMO_MODE=true` shows the \"Try the live demo\" button on the login page.

## Pre-built image (GitHub Packages)

GitHub Actions (`.github/workflows/docker-publish.yml`) builds the image, starts it against PostgreSQL and checks `/api/health` and the demo herd, then publishes it for `linux/amd64` and `linux/arm64`:

| Tag | Built from |
|---|---|
| `ghcr.io/etrent17/cattletrackers:dev` | the integration branch: every finished feature, before it reaches `main` |
| `ghcr.io/etrent17/cattletrackers:latest` | `main` |
| `ghcr.io/etrent17/cattletrackers:sha-<commit>` | that exact commit |

To run it on a dev or test Docker host without the source, copy [`deploy/start.sh`](../deploy/start.sh) to the host (any folder) and run it:

```
./start.sh
```

On the first run it downloads `docker-compose.dev.yml` (if it isn't already next to the script), creates `.env` with generated secrets, picks a free host port (3036, or the next free one above it if something else is using it), starts the app and PostgreSQL, waits until the app answers, and prints its address. The chosen port is saved in `.env` as `APP_PORT`, so the address stays the same on later runs; if that port has been taken by something else in the meantime, it picks the next free one and tells you. Run it again to update to the newest image. `./start.sh stop` stops the stack (data is kept), `./start.sh status` shows the address, `./start.sh logs` follows the app's logs.

Keep `.env`: PostgreSQL fixes `DB_PASSWORD` into its volume on first start. Other settings for `.env`: `IMAGE_TAG=latest` to run the `main` build instead of `dev`, `DEMO_MODE=false` to hide the demo button, `APP_PORT` to choose the port yourself.

Without the script (for example in a Portainer-style stack), use [`deploy/docker-compose.dev.yml`](../deploy/docker-compose.dev.yml) directly and set `SESSION_SECRET`, `DB_PASSWORD` and, if 3036 is taken, `APP_PORT` yourself. The image needs that PostgreSQL service: `docker run` on the image alone stops with a message saying so.

Outside Docker (`npm start`), the app also looks for a free port: if `PORT` (default 3000) is taken it uses the next free one and logs which.

**Access.** New GitHub packages start private. Either the repository owner makes the package public (GitHub → the repository's Packages → `cattletrackers` → Package settings → Change visibility), or each person pulling signs in once with a personal access token that has the `read:packages` scope: `docker login ghcr.io -u <github-username>`. Repository collaborators can pull because the package inherits the repository's access.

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
| `DB_PASSWORD` | PostgreSQL password | `openssl rand -base64 24` |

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

### Production Domains (for Caddyfile)
| Variable | Required | Default | Description |
|---|---|---|---|
| `LANDING_DOMAIN` | Yes | `example.com` | Public landing domain |
| `LANDING_WWW_DOMAIN` | Yes | `www.example.com` | WWW redirect domain |
| `APP_DOMAIN` | Yes | `app.example.com` | Authenticated app domain |

### Cloudflare Tunnel
| Variable | Required | Description |
|---|---|---|
| `CLOUDFLARE_TUNNEL_TOKEN` | Yes (prod) | Tunnel token from Cloudflare Zero Trust |

### Backup Settings
| Variable | Required | Default | Description |
|---|---|---|---|
| `BACKUP_KEEP` | No | `14` | Number of backups to retain |
| `BACKUP_DIR` | No | `./backups` | Backup directory path |

## HTTPS

The app speaks plain HTTP. Serve it over HTTPS by putting a reverse proxy in front. Caddy is the simplest choice: it gets and renews Let's Encrypt certificates on its own.

You need a domain name whose DNS points at the server, and ports 80 and 443 open to the internet.

### Important: Two Mutually Exclusive Production Paths

There are **two separate deployment modes** for production - they are **MUTUALLY EXCLUSIVE** and must not be used simultaneously:

1. **Compose mode (recommended):** Caddy runs inside Compose alongside the app. The app port is **NOT** published to the host (`docker-compose.prod.yml` removes it). Network isolation via Compose networks (`caddy-app`, `app-db`) keeps the app accessible only through Caddy.

2. **Host mode (alternative):** Caddy runs on the host outside Docker. The app port is published to localhost only (`APP_BIND=127.0.0.1`). The app is reachable only via Caddy on the same host.

**Do not mix these modes.** If you use `docker-compose.prod.yml` (Compose mode), the app port is removed from the host entirely. If you use host-mode Caddy, set `APP_BIND=127.0.0.1` in `.env` and use the base `docker-compose.yml` only.

### Caddy on the host

1. [Install Caddy](https://caddyserver.com/docs/install).
2. In `.env`, set `APP_BIND=127.0.0.1` so the app is reachable only through Caddy, then run `docker compose up -d`.
3. Put this in `/etc/caddy/Caddyfile` (use your domain and `APP_PORT`), then `sudo systemctl reload caddy`:

   ```
   cattle.example.com {
       reverse_proxy 127.0.0.1:3036
   }
   ```

4. Open `https://cattle.example.com` and confirm that it loads and you can sign in.
5. Turn on the HTTPS-only settings in `.env` and run `docker compose up -d`:

   ```
   COOKIE_SECURE=true
   HSTS=true
   ```

### Caddy in Compose

Instead of installing Caddy on the host, add it to the stack with `docker-compose.prod.yml`:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

The production override sets up networks (`caddy-app`, `app-db`, `caddy-cloudflared`), removes host port publishing for the app, and runs Caddy inside Compose.

With a `Caddyfile` next to it:

```
app.example.com {
    reverse_proxy app:3000
}
```

The app container listens on `0.0.0.0:3000` internally but is only accessible through the private `caddy-app` network. No host port is published.

### Notes

- The app trusts one proxy hop (`trust proxy` is 1 in `app.js`) and uses the proxy's `X-Forwarded-Proto` header to know a request arrived over HTTPS. Caddy sets that header. Any other proxy (nginx, Traefik) must set it as well, or the secure cookie is never sent and login fails.
- HSTS tells browsers to refuse plain HTTP for the whole `HSTS_MAX_AGE`, and that cannot be undone from the server. To try it out, start with `HSTS_MAX_AGE=300` and raise it once HTTPS has been working for a while. The header does not cover subdomains.
- If sign-in fails with "the session was not saved", `COOKIE_SECURE=true` is set while the site is reached over plain HTTP.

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

Pass a directory to write somewhere else: `scripts/backup.sh /mnt/nas/cattle`.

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
