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

## Architecture decisions and hard blockers — 2026-12-09

The following decisions must be recorded and verified before implementation proceeds. They replace any ambiguous or conflicting ingress assumptions elsewhere in this plan.

### Selected deployment topology

- cloudflared runs in the same Compose project as Caddy.
- cloudflared reaches Caddy over a private Compose network.
- The initial origin scheme is HTTP to Caddy on the private network (http://caddy:80).
- Cloudflare terminates public TLS. Caddy must not add an origin HTTPS redirect unless an HTTPS origin is explicitly configured and redirect-loop testing passes.
- Caddy is the only ingress service for the landing and app hostnames.
- The app is reachable by Caddy over the private network and is not directly published publicly.
- PostgreSQL has no published host port.
- If a host-mode Caddy deployment is ever selected instead, the app host binding must be explicitly set to 127.0.0.1; host-mode Caddy and Compose-mode Caddy must not be documented as simultaneous production paths.

### App bind and network semantics

- Inside its container, the app listens on 0.0.0.0:3000 so Caddy can reach it over the Compose network.
- Production Compose must remove or avoid public host publication of the app port. APP_BIND controls host-port publication; it does not replace the app's internal listen address.
- Caddy, the app, and PostgreSQL use deliberately defined networks with least-privilege membership. Caddy must not be able to reach PostgreSQL directly unless a documented requirement proves it necessary.

### Client IP and proxy trust

The final path is cloudflared → Caddy → Express. Before enabling IP-based rate limiting or audit logging, verify:

- which header Cloudflare provides for the original client IP;
- which header Caddy forwards to Express;
- that direct app access is impossible;
- that Express trusts only the actual proxy path and cannot be spoofed by a direct client;
- that rate limiting uses the verified client IP rather than the Caddy or Tunnel address.

### Contact route contract

The landing form uses the landing hostname as its browser origin:

- browser request: POST /api/contact on the landing hostname;
- Caddy landing-site route: proxy only /api/contact to app:3000/api/contact;
- Express owns validation, CSRF/origin checks, abuse protection, downstream delivery, and response codes;
- Caddy does not implement contact business logic or depend on a non-standard rate-limit module.

The exact route matcher, method restriction, header policy, and upstream path must be tested. Landing-site headers must remain scoped to the landing site; app-host headers must remain app-specific.

### Static site and old-route transition

- site/ is the sole authoritative source for the standalone landing container and is mounted read-only into Caddy or copied into a dedicated Caddy image.
- The duplicate app-served landing implementation must not remain an independently maintained production source.
- The existing app root route remains available for rollback until staging, cutover, and rollback tests pass. It is removed or redirected only in a separately reviewed change.

### Local, staging, and production separation

- Local validation must use a local-only Caddy configuration with HTTP hostnames or an internal test certificate. It must never request public certificates for example.com.
- Staging must use temporary hostnames and a separate Tunnel route before production DNS or routes are changed.
- Production inventory must record Compose project name, service names, image digests, network names, volume names, DNS records, Tunnel ingress rules, environment-variable names, backups, and rollback commands.

### Hard blockers before implementation

1. Remote branch recovery and draft PR creation.
2. Ingress, Tunnel, TLS, and Caddy bind decisions recorded.
3. App bind and network membership verified.
4. Original-client IP propagation verified end to end.
5. Exact contact route and response contract defined.
6. Authoritative static landing source selected.
7. Local/staging/production configurations separated.
8. Backup and rollback procedure written before Tunnel cutover testing.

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
   - route public HTTPS traffic through Cloudflare's TLS edge;
   - avoid an origin HTTPS redirect loop when the Tunnel origin is HTTP.
   **Configuration audit pending.**
7. Enforce private app exposure. In Compose mode, the production app port should not be published; the app listens on `0.0.0.0:3000` only inside the private network. If host-mode Caddy is selected, require `APP_BIND=127.0.0.1`. **Pending verification.**
8. Add or verify health checks for:
   - PostgreSQL;
   - the app's `/api/health` endpoint;
   - Caddy.
   **Pending.**
9. Confirm persistent PostgreSQL storage and Caddy data storage. Caddy certificate persistence is required only if the selected origin configuration uses certificates. **Pending.**
10. Document required environment variables, including:
    - database credentials;
    - session secret;
    - demo mode;
    - cookie security;
    - application port;
    - production domains.
    **Pending.**
11. Define explicit network membership and environment variables so the landing/Caddy service receives no database credentials or application secrets. **Pending audit.**

### Acceptance criteria

- The deployment branch is based on current `main`. **Satisfied locally.**
- `docker compose config` succeeds with production variables. **Not yet tested.**
- App, database, and Caddy containers start successfully. **Not yet tested.**
- Caddy serves the landing page. **Not yet tested.**
- Caddy reaches the app container internally. **Not yet tested.**
- The app is not directly exposed publicly. **Not yet verified.**
- No placeholder domains remain. **Confirmed domains are intentional; documentation references remain to be reviewed.**
- PostgreSQL data and any required Caddy state persist across restarts. **Not yet verified.**

## Part 2: Finish landing-page functionality and security

### Tasks

1. Move inline landing-page JavaScript into an external script.
2. Replace the current contact-form placeholder behavior with the defined same-site `POST /api/contact` contract. The current form only logs data and shows an alert.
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
6. Add abuse protection in the application layer:
   - verified-client-IP rate limiting;
   - honeypot or CAPTCHA;
   - request-size limits;
   - appropriate origin or CSRF protection.
   Do not rely on a non-standard Caddy rate-limit module.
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

Use separate Compose/Caddy inputs for each environment:

- local: HTTP-only hostnames or Caddy internal TLS; no public ACME requests;
- staging: temporary landing and app hostnames with a separate Cloudflare Tunnel route;
- production: confirmed hostnames, production Tunnel routes, and recorded image/volume/network inventory.

Before Tunnel testing, record the current deployment backup and rollback commands. Test the existing app route and the new landing/app routes in parallel until rollback validation passes.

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
- Cloudflare public TLS and the selected origin scheme.

### Cloudflare Tunnel validation

1. Confirm cloudflared placement, Compose network membership, origin scheme, and Caddy port.
2. Add Caddy as the tunnel origin.
3. Route both production hostnames to Caddy.
4. Do not route the public landing hostname directly to the app container.
5. Confirm public landing traffic is not blocked by authentication middleware.
6. Confirm app cookies work over HTTPS.
7. Test from an external network.
8. Verify original-client IP propagation from Cloudflare through Caddy to Express.
9. Check Caddy, app, database, and Tunnel logs during the test.

### Production cutover

1. Back up the existing Compose, Caddy, and Tunnel configuration.
2. Record image digests, volume names, network names, Compose project name, DNS records, Tunnel routes, and rollback commands.
3. Deploy using temporary hostnames first when possible.
4. Keep the existing application route available for rollback.
5. Run the rollback drill and verify the old app route before changing production routes.
6. Switch DNS or Tunnel routes only after staging and rollback tests pass.
7. Monitor the new deployment after cutover.
8. Remove obsolete routes only after confirming stable traffic.
9. Document the final container topology and tested rollback commands.
10. Update the repository deployment documentation and roadmap.
11. Open and merge a reviewed pull request.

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
