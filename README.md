# Cattle Trackers

Cattle Trackers is a livestock management web application: an Express server, a PostgreSQL database, a REST API, and a Bootstrap-based browser interface written as ES modules.

> **Status: prototype under active development.** Features are built on their own branches (see the [roadmap](docs/roadmap.md)) and covered by automated unit, API, and browser tests. Read [known issues](docs/known-issues.md) before relying on any workflow.

## What exists today

- Admin account setup, login, logout, and an optional temporary demo mode
- Per-user cattle records: add, view, edit, delete, search, and filter by health status
- Calving records: a dated calving history per cow, a herd-wide Calving Records page, and adding the calf as a new animal
- Medical records: treatments, vaccinations and vet visits, with upcoming and overdue follow-ups and withdrawal-period markers
- Breeding records: breedings and pregnancy checks, with the expected calving date worked out automatically and a "needs pregnancy check" list
- Weight tracking: weighing history, batch entry, a weight chart and average daily gain per animal
- A dashboard with herd statistics, upcoming calvings, treatments due, and alerts
- Financial records (income and expenses, optionally per animal) with CSV export, and a Financial Reports page
- Performance Reports (herd size over time, calving rate and interval, average daily gain, conception rate) and Health Reports (treatments by type and month, animals under treatment, in quarantine or in withdrawal, overdue and upcoming follow-ups), each with a period filter, CSV export and a print layout
- User management for admins (add, remove, change roles), and a settings page with password change
- Offline use for cattle records: the herd stays visible without a connection, cattle can be added, edited and deleted, and the changes sync when the connection returns (see the user guide, "Working offline")
- A Docker-based installer
- A public marketing landing site with a contact form, plus a production deployment configuration that serves the landing site and the app on separate hostnames behind a Cloudflare Tunnel (see "Production landing deployment status" below)
- Automated tests (unit, API, and a browser smoke test) that also run on GitHub for every push and pull request

## What does not exist yet

- Offline use of anything but cattle records: calvings, weights, treatments, breedings, financial records and reports need a connection
- Automatic scale integration for reading scale tickets and tracking heavy commodity/cattle trucks
- API Documentation and access so agents can automatically retrieve information.

## Production landing deployment status

Status of the [production landing container plan](plan/2026-12-08/landing-container-production-plan.md) as of 2026-12-19. Active architecture: Cloudflare Tunnel → landing:8080 (for landing/www) and → app:3000 (for the app), with PostgreSQL kept private. Caddy is no longer an active origin (the root `Caddyfile` is historical reference only). Domains: `example.com` (landing), `www.example.com` (redirects to the canonical landing domain), `app.example.com` (authenticated app).

### Accomplished

- Landing service (Prompt 4.1, PR #52): dedicated Express container handles the marketing site, `GET /health`, the canonical `www` redirect, and a fixed-destination POST `/api/contact` bridge to the app. It receives no database, SMTP, or session credentials. See [landing/README.md](landing/README.md).
- App service: the main Express app owns all validation, email delivery, and authenticated APIs. The landing hostname exposes no app auth routes.
- Compose and network isolation (Prompt 4.2, PRs #53/#54): least-privilege networks (`app-db`, `landing-app`, `landing-tunnel`, `app-tunnel`), local/staging/production profiles, no published host ports in the tunnel profiles, and the database reachable only by the app.
- CI (Prompt 4.3): the image workflow builds, smoke-tests, and publishes both images (`cattletrackers` and `cattletrackers-landing`); the landing image smoke check covers `GET /health` and the marketing page; the landing unit tests run in the Tests workflow alongside the full end-to-end suite.
- Documentation (Prompt 4.3): deployment docs describe the active tunnel deployment, the contact-bridge contract, the client-IP trust contract and how to verify it, URL-safe database password generation, and deployment/rollback notes that preserve database volumes and keep the previous known-good images until staging is accepted.
- Landing contact form: external JavaScript, server-side validation, field length limits, rate limiting plus honeypot, explicit response codes, and success shown only after backend confirmation; covered by automated API tests and CI.
- Placeholder marketing content replaced; CDN assets kept with SRI.

### Still todo

- Live staging validation on the VPS with a separate staging tunnel token and real staging hostnames (`TUNNEL-VALIDATION-RUNBOOK.md`, updated for the Phase 4 architecture). Not performed by the agent: no tunnel token or staging hostnames were available. In particular, original-client IP propagation must be verified from an external network (and forged forwarding headers tested) before any claim that it works; under the current trust contract the app sees the tunnel connector's address for bridged contact submissions.
- Decide whether production Cloudflare Tunnel should keep publishing `80/443` on the host (it currently allows bypassing Cloudflare) — required before cutover.
- Production cutover (separate explicit owner decision): backups, inventory (image digests, volumes, networks, DNS, tunnel routes), rollback drill, DNS/Tunnel cutover, monitoring, and documentation updates.
- Merge the integration branch `prompt/3.1-local-validation` back into `main` (it carries the 3.1/3.2 work and the e2e app-ready race fixes, PRs #50/#51, and is one commit behind main).

## Quick start

Requires Docker with Compose v2 and openssl.

```
./install.sh
```

Open the printed URL and create the first admin account. See [deployment](docs/deployment.md) for details and manual setup.

## Running the tests

Requires Node 22 and a PostgreSQL database that can be wiped. **The tests delete every user, animal, and session in it**, so they only run against the database named in `TEST_DATABASE_URL`; they ignore `DATABASE_URL` and `.env`.

```
createdb cattle_test
npm ci
export TEST_DATABASE_URL=postgres://postgres@localhost:5432/cattle_test
npm test
```

| Command | What it runs | Needs |
|---|---|---|
| `npm test` | Unit and API tests: every `test/**/*.test.js` or `.test.mjs` file | PostgreSQL |
| `npm run test:unit` | Front-end unit tests only (`test/unit/`) | nothing |
| `npm run test:api` | API tests only (`test/api/`) | PostgreSQL |
| `npm run test:e2e` | Browser tests (`e2e/`, one file at a time): the smoke test (set up, sign in, add a cow, see it on the dashboard and list, delete it) and one file per feature, such as `calving.e2e.js`, `finance.e2e.js`, `settings.e2e.js` and `users.e2e.js` | PostgreSQL, Chromium |

Before the first `npm run test:e2e`, install the browser once with `npx playwright install chromium` (add `--with-deps` on a fresh Linux machine). The offline test (`e2e/offline.e2e.js`) also needs the `openssl` command: it runs the real service worker against a local HTTPS server that stands in for the CDNs (`e2e/helpers/cdn.js`).

How it fits together:

- Tests use Node's built-in runner (`node:test`), `supertest` for the API, and Playwright for the browser. To run one file: `node --test test/api/cattle.test.js`.
- `app.js` builds the Express app without listening, so tests import it directly; `server.js` is the entry point that starts it.
- `test/helpers/api.js` prepares the schema, empties the tables before each test, and has helpers for creating users and signed-in sessions. A new API test file starts with `useDatabase()`.
- Test files run one at a time because they share one database. A new browser test file starts with `useBrowser()` from `e2e/helpers/browser.js`.
- The login rate limit (20 attempts per 15 minutes) would stop the suite, so the helper sets `RATE_LIMIT_DISABLED=true`. This switch is for tests only; never set it on a real server. `test/api/rate-limit.test.js` runs with the limiter on to check it still works.
- The browser test answers CDN requests locally (Bootstrap from `node_modules`, an empty stylesheet for Font Awesome) so it does not depend on the network. Set `E2E_REAL_CDN=true` to load the real CDN files.
- GitHub Actions (`.github/workflows/test.yml`) runs `npm test` and `npm run test:e2e` with a PostgreSQL 16 service on every push and pull request.

## Documentation

- [Roadmap and progress sheets](docs/roadmap.md)
- [Feature inventory](docs/feature-inventory.md)
- [User guide](docs/user-guide.md)
- [Reports and records](docs/reports-and-records.md)
- [Authentication and users](docs/authentication-and-users.md)
- [Architecture and data](docs/architecture-and-data.md)
- [API reference](docs/api.md)
- [Deployment](docs/deployment.md)
- [Production landing container plan](plan/2026-12-08/landing-container-production-plan.md)
- [Known issues](docs/known-issues.md)
- [Testing checklist](docs/testing-checklist.md)

## Original roadmap



- refactor the code for ease of testing & reading
- working prototype
- function login/password handling
- consider performance with pure js over other options
