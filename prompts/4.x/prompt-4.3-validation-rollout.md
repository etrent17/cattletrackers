# Prompt 4.3: CI, Documentation, and Deployment Validation

## Goal

Finish CI and documentation for the split Express architecture, then validate it locally and on staging. This prompt does not authorize production cutover.

## Dependencies and branch

- Prompt 4.2 is merged to main.
- Start from updated main. Use the repository's branch/PR policy and target main.

## CI and documentation

- Update the existing image workflow to build and publish the landing image alongside the main app image, following current repository tag, permission, and pinning conventions. Use a landing-only build context.
- Add a small landing-image smoke check for GET /health and the marketing page. Keep the full end-to-end suite in the existing test workflow.
- Update the root README, deployment docs, environment examples, architecture docs, and runbooks that describe the active deployment. The target is a host-managed tunnel outside the repository routing landing/www to loopback port 8080 and app traffic to loopback port 3000; PostgreSQL is private; Caddy is not an active origin.
- Document that landing forwards only POST /api/contact and the app owns validation and email delivery.
- Document the client-IP trust contract and how to verify it from an external network. Do not claim IP propagation passes without evidence.
- Document URL-safe database password generation. Do not expose any real secret in docs, workflow output, or PR text.
- Add deployment and rollback notes that preserve existing database volumes and retain the old known-good images/config until staging is accepted.

## Local validation

Run the local Compose profile and confirm:
- landing page, assets, /health, app CTA, and canonical www redirect;
- app /api/health, login, and secure-cookie behavior when configured;
- contact bridge forwards only POST /api/contact and returns the app's real response;
- app auth APIs are not exposed on the landing hostname;
- service health and logs are clean of secrets and contact bodies.

## Staging validation

- Use separate staging hostnames and loopback ports; keep the host tunnel's provider config and credentials outside the repository.
- Configure the host tunnel outside the repository to send landing/www traffic to 127.0.0.1:8100 and app traffic to 127.0.0.1:3100.
- Publish only the staging app/landing ports on loopback. Apply external access controls to non-production hostnames.
- From a separate network, verify HTTPS, landing/www behavior, app health/login, contact behavior, and original client-IP propagation. Compare the observed client address to the real client address and test forged forwarding headers.
- Record redacted commands and results. Do not include tokens, passwords, session cookies, SMTP credentials, or full .env output.

## Acceptance

- CI builds and smoke-checks the landing image without exposing secrets.
- Local checks pass, and the staging stack is healthy and reachable through the intended host-managed tunnel origins.
- Contact and client-IP checks pass or have a specific documented blocker with evidence.
- Active deployment docs no longer instruct users to route traffic through Caddy.
- Rollback instructions preserve data and keep the previous image/config available.
- No production DNS or external tunnel-route change, release tag, destructive cleanup, or production data test is performed.

## Verification and delivery

Run relevant automated tests, workflow validation, image builds, and the local/staging checks available to the agent. List any manual checks not performed. Commit focused changes and open a PR targeting main. Production cutover requires a separate explicit owner decision.
