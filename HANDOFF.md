# Handoff: cattletrackers

Last updated: 2026-12-18 (Prompt 4.1 complete; PR #52 open against `main`).

## Project snapshot

- **Repo:** `etrent17/cattletrackers` (GitHub). Livestock management app: Node.js/Express server, PostgreSQL, vanilla-JS frontend (ES modules under `src/`), Docker deployment, Cloudflare Tunnel.
- **Default branch:** `main`. **Active plan: Phase 4** — split the Caddy-served landing into a dedicated Express landing image alongside the Node/Express app (`prompts/README.md` on `main`; Phase 3 prompts 3.1–3.4 are deprecated/historical).
- **Phase 4 order:** 4.1 landing image (**done, PR #52 open**) → 4.2 Compose/network isolation/tunnel routing → 4.3 CI, docs, deployment validation. Prompts live in `prompts/4.x/` on `main`.
- **Branch naming:** `prompt/X.Y-<topic>` for the task stack, `fix/<topic>` for fixes. **Phase 4 PRs target `main`** (the old "target `prompt/3.1-local-validation`" rule is obsolete).
- **Stack:** Express 5, `pg`, argon2, express-session, nodemailer; `node --test` runner (no Jest). `main` Dockerfile base is `node:22-alpine`; the Node 24 upgrade exists only on the unmerged integration branch (see below).

## Current state (as of this writing)

| Item | State |
|---|---|
| **PR #52** — `feat(landing): dedicated Express landing image and contact bridge (Prompt 4.1)` (`prompt/4.1-express-landing` → `main`) | **OPEN**, commit `21d02b3`, branched from `origin/main` `e4579f3`. |
| Local checkout | On `prompt/4.1-express-landing`, tracking origin. |
| **Stash** | `stash@{0}` "pre-4.1: local lvh.me demo experiments" — the uncommitted `site/index.html` + `site/landing.js` edits from the previous session (local-only `lvh.me` demo URL; undefined `setupDemoButton()` call; removed `loadPublicStats()`). **Review and revert or finish before any deploy** — the README flags them as must-not-ship. |
| Untracked working files | `HANDOFF.md`, `TUNNEL-VALIDATION-RUNBOOK.md` (intentionally untracked; runbook is Phase 3-era but may still help the live tunnel work). |
| Integration branch | `prompt/3.1-local-validation` (`f2a89cc`, PRs #49–#51: staging validation, Node 24, e2e app-ready fixes) is **still not merged into `main`** and is one commit behind it. README lists the merge as a todo. |
| Compose files | Untouched by 4.1, as the prompt requires. Landing integration is Prompt 4.2. |

## What was done this session (Prompt 4.1)

Built the dedicated Express landing service in `landing/` (isolated build context):

- `landing/server.js` — Express app factory (`createApp`) + entrypoint:
  - **Host allowlist**: only `LANDING_DOMAIN` / `LANDING_WWW_DOMAIN` served (case-insensitive, port tolerated); unknown Host → 403.
  - **www redirect**: 301 to `https://<LANDING_DOMAIN>` preserving path+query; target built **only** from the configured canonical domain, never from Host/X-Forwarded-Host/Forwarded.
  - **App CTA URLs**: `landing/public/index.html` (copy of `site/index.html`) has its hardcoded `https://app.example.com/login.html` URLs rewritten to `__APP_BASE_URL__` by `landing/sync-assets.sh`; the server replaces the placeholder at request time from the validated `APP_BASE_URL` env (must be a clean http(s) origin — no path/query/credentials).
  - **`GET /health`**: fixed `{"status":"ok"}`, no DB. Registered **before** the host allowlist — discovered during the container smoke test that IP-based healthchecks (Host: 127.0.0.1:...) were getting 403 otherwise.
  - **Security headers**: the exact Prompt 2.11 Caddyfile landing policy via Helmet on every response (incl. bridged ones, single copy like Caddy `header_down`). Gotcha: Helmet's default `frame-ancestors 'self'` is **weaker** than the policy's `'none'` — set explicitly. Tests compare parsed CSP directives, not the exact string (Helmet normalizes order and adds stricter `object-src 'none'` / `script-src-attr 'none'`).
  - **Contact bridge**: only `POST /api/contact` → fixed destination (`CONTACT_BRIDGE_TARGET`, defaults to `APP_BASE_URL` + `/api/contact`). Raw body forwarded byte-for-byte (app's own validation/honeypot/rate limiting run on it), `Origin` preserved (app checks it against `https://$LANDING_DOMAIN` / `https://$LANDING_WWW_DOMAIN`), 32kb limit → 413 JSON, real downstream status/body passthrough, 502 unreachable / 504 timeout, 405 other methods, 404 everything else. No wildcard proxy. Cookies/Authorization dropped.
  - **Client-IP contract**: client-supplied `X-Forwarded-For`/`X-Real-IP`/`CF-Connecting-IP`/`Forwarded` dropped; bridge sets XFF to the immediate peer (tunnel connector) — matches current Caddy `{remote}` behavior. App keeps `trust proxy 1`. **Prompt 4.2 must decide the trust boundary** if real visitor IPs are needed (options in `landing/README.md`).
- `landing/Dockerfile` — `node:22-alpine` (repo policy), non-root, `npm ci --omit=dev`; context limited via `.dockerignore`.
- `landing/public/` — copies of `site/{index.html,landing.js,styles.css}` only; app UI (login.html/login.css/service-worker.js) deliberately excluded. **Re-run `./landing/sync-assets.sh` after any `site/` change.**
- `landing/test/landing.test.js` — 24 tests (node:test + supertest, no DB): host validation, redirects (incl. forged headers), health (incl. by-IP), statics + header policy, bridge allowlist, size limits, downstream errors/timeouts, forged forwarding headers, cookie/auth dropping.
- `landing/README.md` — config table, security policy, asset policy, client-IP contract, 4.2 integration notes.

**Verification:** `cd landing && npm test` → 24/24 pass. `docker build -t cattletrackers-landing landing/` → builds. Container smoke: health by IP, CTA injection, www 301, unknown-host 403, `/login.html` 404, all five security headers present. Not run: staging/production deploy (not authorized), end-to-end bridge against the real app container (that's 4.2).

## Next steps

1. **Prompt 4.2** — Compose, network isolation, and tunnel routing (`prompts/4.x/prompt-4.2-compose-tunnel.md` on `main`). Inputs from 4.1: landing env vars (`LANDING_DOMAIN`, `LANDING_WWW_DOMAIN`, `APP_BASE_URL`, optional `CONTACT_BRIDGE_TARGET`/`BODY_LIMIT`/`PORT`), `GET /health` for healthchecks, no DB/SMTP/session secrets for the landing container, client-IP trust-boundary decision, no published host ports in tunnel profiles.
2. **Prompt 4.3** — CI, documentation, deployment validation (after 4.2).
3. **Resolve `stash@{0}`** (lvh.me experiments): revert or finish before any deploy.
4. **Merge `prompt/3.1-local-validation` into `main`** (README todo; carries Node 24 + e2e fixes). Note the base-image divergence: `main` Dockerfile is `node:22-alpine`, that branch moves to `node:24-alpine` — the landing Dockerfile currently follows `main` (22).
5. Phase 3 leftovers (superseded but possibly useful): live tunnel validation via `TUNNEL-VALIDATION-RUNBOOK.md`, prod Caddy 80/443 publishing decision.

## Environment & tooling notes (this host)

- **Node:** not on default PATH. Prepend: `export PATH="/home/openterminal/.nvm/versions/node/v26.14.0/bin:$PATH"` (local Node v26; CI runs 24 on the integration branch, `main` README says Node 22).
- **GitHub CLI:** invoke as `/usr/bin/gh` (authenticated as `etrent17`).
- **Docker 29.10.1 IS available on this host now** (previous handoff said none) — image builds and container smoke tests work.
- **Default shell is `/bin/sh` (dash):** process substitution `<(...)` fails; wrap bash-specific commands in `bash -c '...'`.
- **Repo line endings are mixed** (some files CRLF, some LF); no `.gitattributes`. New files written with LF.
- **Embedded Postgres** (for app API/e2e tests, not needed for landing tests): `/tmp/pg-e2e` via `embedded-postgres` npm package; start with `node /tmp/pg-e2e/start-pg.js` (prints `PG-READY`; localhost:5432, `postgres`/`postgres`, db `cattle_test`). `/tmp` may be wiped on reboot. Stop with `pkill -f 'start-[p]g.js'` — the bracket trick matters (plain patterns match the shell's own command line and kill the shell).
- **App tests:** `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/cattle_test npm test` (unit+API) / `npm run test:e2e` (browser; files run one at a time and share one DB — never run two suites concurrently).
- **CI workflows** (`.github/workflows/`): `test.yml`, `docker-smoke.yml`, `docker-publish.yml`. Landing tests are NOT yet wired into CI (Prompt 4.3 scope); root `npm test` glob doesn't pick up `landing/test/`.
- **Host noise:** `postgres` processes owned by uid 70 are NOT ours; leave them alone.

## Key technical context

- **App bootstrap:** `start()` → `boot()` → … → `body[data-app-ready]="true"` → SyncController. Any e2e test clicking a nav link must `waitForAppReady(page)` first (contract since PR #50/#51).
- **E2E helpers:** `e2e/helpers/browser.js` (newer, preferred; exports `waitForAppReady`) vs `e2e/helpers.js` (older). CDN requests route to local `node_modules/bootstrap` unless `E2E_REAL_CDN=true`.
- **Landing vs app domains:** the landing hostname proxies only `/api/contact` to the app; `/api/auth/*` and `/api/public/stats` 404 there and `site/landing.js` degrades gracefully (caught fetch errors). The landing image preserves this: those paths 404, nothing is proxied.
- **Contact origin check** (`routes/contact.js`): allows missing Origin or `https://$LANDING_DOMAIN` / `https://$LANDING_WWW_DOMAIN` — the bridge preserves Origin so this keeps working unchanged.
- **Compose `DATABASE_URL`:** built by `docker-compose.yml` from `DB_USER`/`DB_PASSWORD`/`DB_NAME`; the `DATABASE_URL=` line in `.env` is a placeholder Compose ignores.
- **Tunnel/IP chain (current prod):** Internet → Cloudflare edge (TLS) → tunnel → cloudflared → Caddy:80 → app. Real client IP arrives in `CF-Connecting-IP`; Caddy sets XFF to `{remote}` (the tunnel peer), so the contact rate limiter currently keys on the tunnel address — the open risk from the Phase 3 audit, now to be resolved in 4.2's trust-boundary decision.

## Pitfalls

- Don't commit stray untracked files (`HANDOFF.md`, `TUNNEL-VALIDATION-RUNBOOK.md`) or the stashed `site/` experiments without checking with the user.
- Phase 4 PRs target `main`; don't reuse the old integration-branch targeting.
- Helmet CSP defaults can be weaker than an explicit policy (`frame-ancestors 'self'` vs `'none'`) — always compare parsed directives and set the policy explicitly.
- When re-running a flaky-looking CI failure, check whether the same commit passed in another run before assuming the PR caused it.
- The staging tunnel is outbound-only (cloudflared dials out); no inbound VPS firewall ports needed.