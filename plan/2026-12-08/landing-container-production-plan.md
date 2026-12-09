# Production Landing Container Plan

Date: 2026-12-08
Repository: etrent17/cattletrackers

## Objective

Deploy the public marketing site in a separate container while keeping the authenticated Cattle Trackers application isolated behind its own app hostname.

Target architecture:

```
Cloudflare Tunnel
        |
      Caddy
     /     \
 Landing   App
 site      container
              |
          PostgreSQL
```

Expected domains:

- `example.com` — public landing site
- `www.example.com` — redirects to the canonical landing domain
- `app.example.com` — authenticated application

These domains are confirmed for the current deployment configuration. They are not being replaced in the current repository state.

## Progress update — 2026-12-09

### Completed

- Created local deployment branch `deployment/landing-container-production` from current `main`.
- Confirmed the branch started at main commit `4bb21a95f4f499bffcc841c848f2e373d25310d8`.
- Imported the existing `origin/feature/marketing-site-subdomain` deployment work.
- Confirmed the feature branch differs from current `main` by three deployment files:
  - `Caddyfile`
  - `deploy/docker-compose.landing.example.yml`
  - `site/index.html`
- Removed trailing whitespace from `site/index.html`.
- Confirmed the staged whitespace check passed.
- Committed the imported work as `0abaf81`:
  `Bring marketing site deployment configuration onto production branch`.
- Confirmed the deployment branch was clean after the commit.
- Confirmed the existing landing and app links already use the confirmed domains.

### Current blockers and notes

- The production Compose configuration has not yet been audited or converted.
- A targeted `git grep` audit unexpectedly returned no matches for the Compose file; direct Git file verification is still required.
- The imported `Caddyfile` is intentionally tracked with a forced add because the repository currently ignores that filename.
- `docs/deployment.md` contains `cattle.example.com` references that have not been changed; documentation cleanup should be handled after confirming their intended meaning.
- No Docker Compose build, startup, health-check, or internal-routing validation has been completed yet.

## Part 1: Bring the deployment architecture up to date

### Tasks

1. Create a deployment branch from the current `main`. **Completed locally.**
2. Bring the existing `feature/marketing-site-subdomain` work onto that branch. **Completed locally in commit `0abaf81`.**
3. Ensure the branch includes the current landing-page routing changes from PR #24. **Current main already contained the earlier routing changes; the feature comparison showed only the three deployment files above.**
4. Replace all `example.com` and `app.example.com` placeholders. **Domain values confirmed as intentional for this deployment; no replacement is currently required.**
5. Convert the example landing Compose override into a documented production Compose configuration. **Pending.**
6. Configure Caddy to:
   - serve the static landing site;
   - redirect `www` to the canonical domain;
   - reverse-proxy the app hostname to the app container;
   - force HTTPS.
   **Configuration audit pending.**
7. Bind the app host port privately with `APP_BIND=127.0.0.1` when Caddy runs on the same host. **Pending verification.**
8. Add or verify health checks for:
   - PostgreSQL;
   - the app's `/api/health` endpoint;
   - Caddy.
   **Pending.**
9. Confirm persistent storage for PostgreSQL and Caddy certificate data. **Pending.**
10. Document required environment variables, including:
    - database credentials;
    - session secret;
    - demo mode;
    - cookie security;
    - application port;
    - production domains.
    **Pending.**
11. Ensure the landing container does not contain database credentials or application secrets. **Pending audit.**

### Acceptance criteria

- The deployment branch is based on current `main`. **Satisfied locally.**
- `docker compose config` succeeds with production variables. **Not yet tested.**
- App, database, and Caddy containers start successfully. **Not yet tested.**
- Caddy serves the landing page. **Not yet tested.**
- Caddy reaches the app container internally. **Not yet tested.**
- The app is not directly exposed publicly. **Not yet verified.**
- No placeholder domains remain. **Confirmed domains are intentional; documentation references remain to be reviewed.**
- Data and TLS certificate volumes persist across restarts. **Not yet verified.**

## Part 2: Finish landing-page functionality and security

### Tasks

1. Move inline landing-page JavaScript into an external script.
2. Replace the current contact-form placeholder behavior. The current form only logs data and shows an alert.
3. Select and implement the real contact submission destination:
   - an application API endpoint;
   - a dedicated contact service; or
   - an approved email/webhook provider.
4. Validate all submitted fields server-side:
   - name;
   - email;
   - phone;
   - farm size;
   - interests;
   - message.
5. Enforce field length limits and reject malformed input.
6. Add abuse protection:
   - rate limiting;
   - honeypot or CAPTCHA;
   - request-size limits;
   - appropriate origin or CSRF protection.
7. Return explicit success, validation-error, rate-limit, and server-error responses.
8. Only show a success message after the backend confirms the submission.
9. Verify the Start Demo and Sign In links point to the production app hostname.
10. Remove or replace placeholder marketing content:
    - fake statistics;
    - fake testimonials;
    - placeholder telephone number;
    - placeholder sales email;
    - outdated copyright year.
11. Add a restrictive Caddy security policy:
    - Content-Security-Policy;
    - Referrer-Policy;
    - X-Content-Type-Options;
    - Permissions-Policy;
    - HTTPS enforcement.
12. Decide whether Bootstrap and Font Awesome remain CDN dependencies or are pinned and served locally.
13. Add automated tests for:
    - valid contact submission;
    - invalid contact submission;
    - rate limiting;
    - failed downstream delivery;
    - landing-page link targets.

### Acceptance criteria

- A valid contact submission reaches the intended destination.
- Invalid and abusive submissions are rejected safely.
- The form does not claim success when delivery fails.
- The landing page works without unsafe inline scripts.
- All production links are correct.
- No private app routes, source files, or secrets are exposed by the landing container.
- Contact-form behavior is covered by automated tests.

## Part 3: Validate, deploy, and cut over traffic

### Local and staging validation

Run:

```bash
docker compose config
docker compose build
docker compose up -d
docker compose ps
docker compose logs --tail=100
```

Verify:

```bash
curl -I https://example.com/
curl -I https://www.example.com/
curl -I https://app.example.com/
curl -I https://app.example.com/login.html
curl -I https://app.example.com/api/health
```

Test:

- landing page HTML;
- CSS, JavaScript, fonts, and images;
- mobile navigation;
- canonical-domain redirect;
- app login;
- demo flow;
- signed-in dashboard;
- application API;
- service worker;
- blocked or unavailable `/src/*` paths;
- successful contact submission;
- invalid contact submission;
- rate-limited contact submission;
- HTTPS certificate issuance.

### Cloudflare Tunnel validation

1. Add Caddy as the tunnel origin.
2. Route both production hostnames to Caddy.
3. Do not route the public landing hostname directly to the app container.
4. Confirm public landing traffic is not blocked by authentication middleware.
5. Confirm app cookies work over HTTPS.
6. Test from an external network.
7. Check Caddy, app, database, and tunnel logs during the test.

### Production cutover

1. Back up the existing Compose and tunnel configuration.
2. Deploy using temporary hostnames first when possible.
3. Keep the existing application route available for rollback.
4. Switch DNS or tunnel routes only after staging tests pass.
5. Monitor the new deployment after cutover.
6. Remove obsolete routes only after confirming stable traffic.
7. Document rollback commands and the final container topology.
8. Update the repository deployment documentation and roadmap.
9. Open and merge a reviewed pull request.

### Final acceptance criteria

Deployment is complete only when:

- the landing hostname serves the landing container;
- the app hostname serves the application container;
- HTTPS works for both domains;
- the app is not publicly bypassable;
- login and demo flows pass;
- contact submissions are confirmed end-to-end;
- no startup or routing errors appear in logs;
- persistent data survives restart;
- rollback instructions are documented;
- all automated and manual checks pass.
