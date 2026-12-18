# Prompt 4.1: Dedicated Express Landing Image and Contact Bridge

## Goal

Replace the Caddy-served marketing site with a dedicated Express landing image. Keep the existing Node/Express app as the owner of contact validation, SMTP delivery, authentication, application APIs, and app UI.

## Dependencies and branch

- Start from main after reviewing the latest deployment files and prompt index.
- Use the repository's branch/PR policy; target main.
- Do not edit Compose routing or remove active Caddy services in this prompt.

## Inspect

Use rg to locate the current static landing files, Caddy document root and headers, app URL configuration, /api/contact route, and image/build conventions. Read only files needed for this task.

## Implementation

- Create an isolated landing build context, preferably landing/, with its own package manifest, lockfile, Express entrypoint, and Dockerfile.
- Serve the current marketing assets from this image. Preserve page content and behavior; do not redesign the site or copy the authenticated app UI into the landing image.
- Add GET /health for container health checks.
- Move the effective landing security-header policy to the landing Express service. Use Helmet or equivalent and preserve the existing CSP requirements. Do not add unsafe-inline script permissions unless the existing assets require them and the reason is documented.
- Configure allowed landing and www hostnames explicitly. Build the app CTA URL from validated, non-secret runtime configuration. Never use an untrusted Host header to construct links or redirects.
- Implement a canonical www redirect that preserves path and query and cannot be redirected to an attacker-controlled host.
- Implement only POST /api/contact as a fixed-destination bridge to the existing app route. Reject other methods and paths; never create a wildcard proxy. Preserve the Origin header so the app's current origin validation continues to work. Set body-size limits and pass through the app's real status and response.
- Do not give the landing service database credentials, SMTP credentials, session secrets, or app authentication routes.
- Run as non-root with production dependencies only. Pin the Node base image according to the repository policy. Keep the image context limited to landing files and required assets.
- Determine a safe client-IP forwarding contract with the app. Do not blindly trust client-provided X-Forwarded-For or CF-Connecting-IP. Add tests for forged forwarding headers; coordinate the trust boundary with Prompt 4.2.

## Files

Expected new files: landing/package.json, landing/package-lock.json, landing/server.js, landing/Dockerfile, landing tests, and landing assets or a clearly documented asset copy/mount. Confirm actual repository paths before editing.

## Acceptance

- The image builds and runs independently of the main app image.
- Landing page, assets, app CTA, health endpoint, and www redirect work.
- Only POST /api/contact is forwarded to the fixed app destination.
- Landing cannot reach PostgreSQL and does not serve app authentication routes.
- Security headers match the existing landing policy.
- Tests cover host validation, redirect handling, health, static responses, contact allowlist, size limits, downstream errors, and forged forwarding headers.
- Compose remains unchanged in this prompt; report any integration requirement for Prompt 4.2.

## Verification and delivery

Run the landing package tests and build the image. Report exact commands and results. Do not deploy staging or production. Commit focused changes and open a PR targeting main.
