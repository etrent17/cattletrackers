# Handoff: cattletrackers

Last updated: 2026-12-19 (Prompts 4.1 and 4.2 merged to `main`; Prompt 4.3 CI/docs work complete on `prompt/4.3-ci-docs-deployment`, pending PR review).

## Project snapshot

- **Repo:** `etrent17/cattletrackers` (GitHub). Livestock management app: Node.js/Express server, PostgreSQL, vanilla-JS frontend (ES modules under `src/`), Docker deployment, Cloudflare Tunnel.
- **Default branch:** `main`. **Active plan: Phase 4** — split the Caddy-served landing into a dedicated Express landing image alongside the Node/Express app (`prompts/README.md` on `main`; Phase 3 prompts 3.1–3.4 are deprecated/historical).
- **Phase 4 order:** 4.1 landing image (**done, PR #52 merged**) → 4.2 Compose/network isolation/tunnel routing (**done, PRs #53/#54 merged**) → 4.3 CI, docs, deployment validation (**done locally; PR pending**, branch `prompt/4.3-ci-docs-deployment`; live staging validation remains an owner task). Prompts live in `prompts/4.x/` on `main`.
- **Branch naming:** `prompt/X.Y-<topic>` for the task stack, `fix/<topic>` for fixes. **Phase 4 PRs target `main`** (the old "target `prompt/3.1-local-validation`" rule is obsolete).
- **Stack:** Express 5, `pg`, argon2, express-session, nodemailer; `node --test` runner (no Jest). `main` Dockerfile base is `node:22-alpine`; the Node 24 upgrade exists only on the unmerged integration branch (see below).

## Current state (as of this writing)

| Item | State |
|---|---|
| **PR #52** — landing image + contact bridge (Prompt 4.1) | **MERGED** into `main`. |
| **PRs #53/#54** — Compose, network isolation, tunnel routing (Prompt 4.2) | **MERGED** into `main` (`69a0e90`). Note: the `Docker image` workflow run on the merge commit **failed** — the landing smoke step in `docker-publish.yml` started the landing container without its required env vars; fixed on the 4.3 branch. |
| Local checkout | On `prompt/4.3-ci-docs-deployment`, branched from `origin/main` `69a0e90`. |
| **Stash** | `stash@{0}` "pre-4.1: local lvh.me demo experiments" — still present. **Review and revert or finish before any deploy** — the README flags them as must-not-ship. |
| Working docs | `HANDOFF.md` and `TUNNEL-VALIDATION-RUNBOOK.md` are now **tracked** on `main` (committed in 4.2). The runbook was rewritten for the Phase 4 architecture on the 4.3 branch (no Caddy, `landing:8080`/`app:3000`, hex DB password, forged-header test). |
| Integration branch | `prompt/3.1-local-validation` (`f2a89cc`, PRs #49–#51: staging validation, Node 24, e2e app-ready fixes) is **still not merged into `main`** and is one commit behind it. README lists the merge as a todo. |
| Compose files | Landing integration landed in 4.2: local/staging/prod profiles, least-privilege networks, no published host ports in the tunnel profiles. |

## What was done on the 4.3 branch (Prompt 4.3)

- **CI:** fixed the broken landing smoke in `docker-publish.yml` (missing `LANDING_DOMAIN`/`LANDING_WWW_DOMAIN`/`APP_BASE_URL` env vars — the container exited and the step failed on `main`); added fail-fast with container logs and a marketing-page/CTA-placeholder content check; same hardening in `docker-smoke.yml`; wired the landing unit tests (`cd landing && npm ci && npm test`) into `test.yml` (the root `npm test` glob does not pick up `landing/test/`).
- **Two small fixes found during local validation:** (1) the app healthcheck in `docker-compose.yml` used `http://localhost:3000`, but inside the container `localhost` can resolve to `::1` first while the app listens on IPv4 only (`listenOnFreePort` binds `0.0.0.0`), so the container was permanently marked unhealthy even when healthy — changed to `127.0.0.1` (the landing healthcheck is unaffected: landing binds `::` dual-stack). (2) `.gitignore` did not cover `.env.staging`/`.env.production` (the runbook claimed it did) — added both.
- **Local validation (all passed):** landing `/health`, marketing page (title, CTA injected from `APP_BASE_URL`, no placeholder left), assets, canonical www 301, host allowlist (unknown Host → 403), app UI 404 on landing; app `/api/health`, login 200 with `HttpOnly; SameSite=Lax` cookie (`COOKIE_SECURE=false`), and with `COOKIE_SECURE=true` express-session withholds `Set-Cookie` over plain HTTP (by design) and sends `Secure` when the request is secure (`X-Forwarded-Proto: https` under `trust proxy 1`); contact bridge passes the app's real 400 validation JSON through, returns 405 for GET/PUT, and app auth/API routes 404 on the landing hostname; all three services healthy; app/landing logs contain no secrets or contact bodies. Test suites: landing 25/25, root 801/801 (against the local `cattle-test-pg` Postgres).
- **Docs:** `docs/deployment.md` gained the split-deployment section (contact-bridge contract, client-IP trust contract + external verification steps, staging profile, deployment/rollback notes preserving `pgdata` and old images); `DB_PASSWORD` guidance changed to URL-safe `openssl rand -hex 24`; `.env.example` updated (staging tunnel token, no Caddy references); `TUNNEL-VALIDATION-RUNBOOK.md` rewritten for Phase 4; `landing/README.md` and `landing/server.js` stale 4.2 notes updated; root README status section refreshed; `docs/architecture-and-data.md` gained a deployment-topology section; `Caddyfile` marked historical/not-an-active-origin; stale Caddy comment in `routes/contact.js` fixed.
- **Not performed (owner):** live staging/Cloudflare validation — no staging tunnel token or real staging hostnames were available on this host (`.env.staging` does not exist; the `CLOUDFLARE_TUNNEL_TOKEN` in `.env.local` belongs to the lvh.me local demo, not a staging deployment); the runbook documents the manual steps. Client-IP propagation is **not claimed to pass**; the docs state the current contract (app sees the tunnel connector's address for bridged contact submissions) and the verification procedure.
- **Pre-existing issue observed, not fixed (out of 4.3 scope):** `routes/contact.js` uses `keyGenerator: (req) => req.ip`, which makes express-rate-limit v8 log a non-fatal `ERR_ERL_KEY_GEN_IPV6` ValidationError at startup (the app runs fine; the error is logged, not thrown). Worth a separate fix using the `ipKeyGenerator` helper.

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

1. **Finish Prompt 4.3** — local Compose validation, PR against `main` (branch `prompt/4.3-ci-docs-deployment`). Production cutover requires a separate explicit owner decision.
2. **Live staging validation (owner)** — follow the rewritten `TUNNEL-VALIDATION-RUNBOOK.md` with a separate staging tunnel token and real staging hostnames; verify client-IP propagation and forged headers from an external network and record redacted results.
3. **Resolve `stash@{0}`** (lvh.me experiments): revert or finish before any deploy.
4. **Merge `prompt/3.1-local-validation` into `main`** (README todo; carries Node 24 + e2e fixes). Note the base-image divergence: `main` Dockerfile is `node:22-alpine`, that branch moves to `node:24-alpine` — the landing Dockerfile currently follows `main` (22).
5. Prod Caddy 80/443 publishing decision (historical: applies to the old prod stack; the Phase 4 prod profile publishes no host ports).

## Environment & tooling notes (this host)

- **Node:** not on default PATH. Prepend: `export PATH="/home/openterminal/.nvm/versions/node/v26.14.0/bin:$PATH"` (local Node v26; CI runs 24 on the integration branch, `main` README says Node 22).
- **GitHub CLI:** invoke as `/usr/bin/gh` (authenticated as `etrent17`).
- **Docker 29.10.1 IS available on this host now** (previous handoff said none) — image builds and container smoke tests work.
- **Default shell is `/bin/sh` (dash):** process substitution `<(...)` fails; wrap bash-specific commands in `bash -c '...'`.
- **Repo line endings are mixed** (some files CRLF, some LF); no `.gitattributes`. New files written with LF.
- **Embedded Postgres** (for app API/e2e tests, not needed for landing tests): `/tmp/pg-e2e` via `embedded-postgres` npm package; start with `node /tmp/pg-e2e/start-pg.js` (prints `PG-READY`; localhost:5432, `postgres`/`postgres`, db `cattle_test`). `/tmp` may be wiped on reboot. Stop with `pkill -f 'start-[p]g.js'` — the bracket trick matters (plain patterns match the shell's own command line and kill the shell).
- **App tests:** `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/cattle_test npm test` (unit+API) / `npm run test:e2e` (browser; files run one at a time and share one DB — never run two suites concurrently).
- **CI workflows** (`.github/workflows/`): `test.yml`, `docker-smoke.yml`, `docker-publish.yml`. Landing unit tests are wired into `test.yml` on the 4.3 branch (`cd landing && npm ci && npm test`); the root `npm test` glob still doesn't pick up `landing/test/`.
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