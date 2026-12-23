---
name: cattletrackers
description: Fast repository navigation and safe-change guidance for the Cattle Trackers app. Use when locating code, editing the landing site, contact form, API, Compose deployment, or tests.
---

# CattleTrackers repository guide

Use this guide to find the right file quickly. Confirm details in the current checkout when they may have changed.

## Start with a narrow search

- Check repository instructions and working tree first: `rg --files -g 'AGENTS.md' -g 'SKILL.md'` and `git status --short`.
- List paths with `rg --files`; search symbols with `rg -n 'term' <small relevant paths>`.
- Read only the matching function and nearby context. Avoid dumping whole files or broad directory trees.
- Before editing, identify the source of truth and whether a file is generated or copied.

## Project map

| Area | Start here |
|---|---|
| App startup | `server.js` initializes PostgreSQL schema and starts the server; `app.js` builds Express middleware, routes, and static serving. |
| API behavior | `routes/`; find route registration in `app.js`. Check the registered route before assuming an endpoint exists. |
| Browser app | `src/` for app modules; `public/` for served app assets. |
| Marketing page source | `site/index.html`, `site/landing.js`, and `site/styles.css`. |
| Landing image | `landing/server.js` serves assets from `landing/public/`. That service owns the landing host, www redirect, health route, and a fixed `POST /api/contact` bridge. It does not proxy app auth or arbitrary API paths. |
| Landing asset sync | `landing/sync-assets.sh` copies the three marketing files from `site/` to `landing/public/` and rewrites app CTA URLs for runtime `APP_BASE_URL` injection. After changing marketing sources, run `bash landing/sync-assets.sh` and include the generated copies in the diff. |
| Contact delivery | Form is in the marketing page; bridge is in `landing/server.js`; validation and SMTP delivery are in the app’s contact route (currently `routes/contact.js`). SMTP settings are documented in `.env.example`. |
| Compose/deployment | `docker-compose.yml`, `docker-compose.staging.yml`, `docker-compose.prod.yml`, and `docs/deployment.md`. |
| Staging tunnel checks | `TUNNEL-VALIDATION-RUNBOOK.md`. The host-managed `cloudflared` process, token, and provider routes are outside this repository. |
| Tests | Root scripts are in `package.json`; landing service tests and scripts are in `landing/package.json`. Root test glob may not include `landing/test/`, so run the relevant suite separately when needed. |

## Deployment facts to preserve

- The app and landing service are separate containers; PostgreSQL is reachable by the app, not the landing service.
- Production origins are app `127.0.0.1:3000` and landing `127.0.0.1:8080`. Staging uses app `127.0.0.1:3100` and landing `127.0.0.1:8100`.
- `.env.staging` and `.env.production` contain private settings. Never print, commit, or ask the user to paste secrets.
- The landing service forwards only the contact POST to the app. App authentication and other app APIs belong on the app hostname.
- Contact email uses the app’s SMTP variables. `CONTACT_EMAIL_FROM` must be accepted by the configured mail provider; do not put SMTP credentials in the landing container.

## Safe, low-token change loop

1. Search for the exact route, symbol, text, or setting with `rg -n`.
2. Trace only one step outward to confirm the caller, registration, or generated-file relationship.
3. Make the smallest patch against the file’s current contents. Don’t overwrite a whole file or use guessed line ranges with `sed`.
4. If an exact replacement fails, reread the current file and match its actual whitespace/newlines; don’t retry stale target text.
5. Review `git diff --check` and `git diff -- <changed paths>`. Confirm unrelated behavior remains intact.
6. Run only the relevant existing test or check when verification is requested or needed for the task. Don’t add tests or broaden the change without a reason.

Treat old handoffs, comments, and prior model summaries as historical context. Verify current code and deployment docs before relying on them.
