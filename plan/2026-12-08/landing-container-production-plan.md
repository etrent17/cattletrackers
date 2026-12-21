# Landing and App Deployment Plan

## Current plan

The current deployment uses separate Express containers for the public landing
site and the authenticated application. A tunnel process is managed on the VPS
outside this repository and routes public traffic to loopback-only host ports.

- Landing and www hostnames -> `http://127.0.0.1:8080`
- Application hostname -> `http://127.0.0.1:3000`
- PostgreSQL has no published host port.
- The landing container reaches the app only for the fixed contact-form bridge.
- The tunnel daemon, credentials, provider settings, and public routes do not
  live in this repository.

For staging, use separate ports (landing 8100, app 3100) and separate hostnames.

## Deployment sequence

1. Create untracked production and staging environment files with unique
   application/database credentials and the correct loopback ports.
2. Configure the VPS-managed tunnel outside this repository to reach those
   loopback origins.
3. Validate staging from an external network: TLS, landing/www redirects, app
   health/login, contact delivery, and forwarding-header behavior.
4. Record current image IDs, configuration, networks, volumes, and a verified
   PostgreSQL backup before production deployment.
5. Deploy with the production Compose profile and preserve the prior images,
   environment file, and backup until the rollout is accepted.

## Security boundaries

- PostgreSQL is reachable only by the app over the private `app-db` network.
- The landing and app origins bind to loopback for the external tunnel process.
- The host tunnel daemon does not join the Compose project or any container
  network.
- The contact bridge accepts only `POST /api/contact`; the app owns validation,
  rate limiting, and email delivery.
- Do not rely on forwarded client-IP metadata until staging tests confirm the
  app sees the expected address and rejects forged headers.
- Do not include secrets, cookies, contact bodies, or complete environment
  files in logs or deployment records.

## Rollback

Keep `pgdata` intact. Restore the previous application and landing image tags
or digests and the matching environment/Compose files. Restore the database
backup only if the deployed version introduced an incompatible schema change.
