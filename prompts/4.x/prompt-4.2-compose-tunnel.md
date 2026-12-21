# Prompt 4.2: Compose, Network Isolation, and Tunnel Routing

## Goal

Integrate the dedicated landing Express image into local, staging, and production Compose profiles. Publish loopback origins for the host-managed tunnel to reach and remove Caddy from active deployment configurations.

## Dependencies and branch

- Prompt 4.1 is merged to main.
- Start from updated main. Use the repository's branch/PR policy and target main.

## Inspect

Search all Compose files, Caddyfiles, environment templates, installer scripts, CI workflows, and deployment docs for caddy, host tunnel daemon, landing, contact, and published ports. Read the relevant files only.

## Compose and networks

- Add the landing service using its isolated build context and internal port 8080.
- Use least-privilege networks:
  - db joins only the app/database network.
  - app joins the database network and the private landing-to-app network required for contact forwarding.
  - landing joins only the private landing-to-app network.
  - The host tunnel reaches only loopback-published app and landing ports; PostgreSQL has no published host port.
- Publish app and landing ports on loopback in staging/production so the host tunnel can reach them. Never publish the database port.
- Use health checks for app and landing. Make startup dependencies wait for health where Compose supports it.
- Remove Caddy services, mounts, networks, health checks, and dependencies from active profiles only after their replacements pass local integration checks. Delete Caddyfiles only if no supported configuration uses them.
- Keep app authentication routes on the app hostname. Landing forwards only POST /api/contact.

## Host tunnel and environment

- Landing hostname -> HTTP 127.0.0.1:8080.
- www hostname -> HTTP 127.0.0.1:8080; landing Express handles the redirect.
- App hostname -> HTTP 127.0.0.1:3000.
- No database origin and no origin-side HTTP-to-HTTPS redirect. The external edge terminates public TLS.
- Keep tunnel credentials and provider-specific routing outside the repository; keep app/database credentials in untracked environment/secrets storage.
- Correct unsafe database-password instructions. Compose currently builds DATABASE_URL from DB_PASSWORD; use URL-safe generation such as openssl rand -hex 24 or implement safe URL encoding. Do not place a raw base64 password with reserved URL characters in the URL. Do not rotate an existing database password or delete volumes as part of this task.

## Acceptance

- Compose config validates for local, staging, and production profiles.
- Local stack builds and reaches healthy status.
- A request from landing to the app contact route works over the private network.
- Network inspection confirms landing and the host tunnel cannot reach PostgreSQL.
- Staging/production publish app and landing origins on loopback only; the database has no published host port.
- No active Compose profile depends on Caddy or includes the host tunnel daemon; staging/production origins bind to loopback on the documented ports.
- Existing database volumes and credentials remain intact.

## Verification and delivery

Run Compose config validation and local integration checks. Do not change live external tunnel routes or deploy production. Report any external dashboard action required. Commit focused changes and open a PR targeting main.
