# Prompt 1.7: Private App Exposure

## Task
Enforce private app exposure:
- In Compose mode: production app port should not be published; app listens on `0.0.0.0:3000` only inside the private network
- If host-mode Caddy is selected: require `APP_BIND=127.0.0.1`
- Host-mode Caddy and Compose-mode Caddy must not be documented as simultaneous production paths

## Dependencies
- **Prompt 1.5** (Production Compose Configuration)
- **Prompt 1.6** (Caddy Configuration)

## Context
- Current `docker-compose.yml` publishes app port: `"${APP_BIND:-0.0.0.0}:${APP_PORT:-3000}:3000"`
- App listens on `0.0.0.0:3000` internally (hardcoded in `server.js` / Dockerfile `EXPOSE 3000`)
- Production must remove host port publication
- `APP_BIND` controls host-port publication only, not internal listen address

## Files to Modify
- `docker-compose.prod.yml` (override app service)
- `docker-compose.yml` (document production vs local difference)
- `.env.example` (verify APP_BIND default)

## Requirements

### In `docker-compose.prod.yml`
Override the app service to remove port publishing:
```yaml
services:
  app:
    # Remove the ports section entirely for production
    # ports: []  # or simply omit
    networks:
      - caddy-app
      - app-db
    environment:
      # Explicitly set for production
      APP_BIND: 127.0.0.1
```

### In `docker-compose.yml` (base)
Add comment clarifying production override:
```yaml
services:
  app:
    ports:
      # PRODUCTION: This port mapping is REMOVED in docker-compose.prod.yml
      # Set APP_BIND=127.0.0.1 only for host-mode Caddy (not Compose mode)
      - "${APP_BIND:-0.0.0.0}:${APP_PORT:-3000}:3000"
```

### Update `.env.example`
Ensure `APP_BIND=0.0.0.0` is default (for local dev), with comment:
```env
# Host address to bind the app port to
# Default 0.0.0.0 (all interfaces) for local development
# PRODUCTION (Compose mode): REMOVED in docker-compose.prod.yml - no host port published
# PRODUCTION (Host-mode Caddy): Set to 127.0.0.1 so app only reachable via Caddy on same host
APP_BIND=0.0.0.0
```

### Documentation
Update `docs/deployment.md` to clarify:
- Compose mode (recommended): Caddy in Compose, app port NOT published, networks isolate app
- Host mode (alternative): Caddy on host, `APP_BIND=127.0.0.1`, app port published to localhost only
- These are MUTUALLY EXCLUSIVE production paths - do not mix

## Acceptance Criteria
- [ ] `docker-compose.prod.yml` app service has no `ports` section
- [ ] `docker-compose.prod.yml` app service has `APP_BIND=127.0.0.1` in environment
- [ ] Base `docker-compose.yml` has clarifying comments
- [ ] `.env.example` has correct documentation for APP_BIND
- [ ] `docs/deployment.md` documents mutual exclusivity of Compose vs host mode
- [ ] App container still listens on `0.0.0.0:3000` internally (verified)

## Verification Steps
```bash
# 1. Validate production compose removes port
docker compose -f docker-compose.yml -f docker-compose.prod.yml config | grep -A5 "app:"
# Should NOT show "ports:" under app service

# 2. Verify APP_BIND in production
docker compose -f docker-compose.yml -f docker-compose.prod.yml config | grep -A10 "app:" | grep APP_BIND
# Should show "APP_BIND: 127.0.0.1"

# 3. Start stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 4. Verify app NOT accessible on host port
curl -f http://localhost:3036/api/health && echo "FAIL: App exposed on host" || echo "PASS: App not exposed"

# 5. Verify app accessible internally via Caddy
curl -f http://localhost/api/health -H "Host: app.example.com"

# 6. Verify app listens on 0.0.0.0:3000 inside container
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec app ss -tlnp | grep :3000
# Should show "LISTEN 0 128 *:3000" (0.0.0.0:3000)

# 7. Verify base compose still works for local dev
docker compose -f docker-compose.yml up -d --build
curl -f http://localhost:3036/api/health  # Should work locally
docker compose -f docker-compose.yml down
```

## Branch
`prompt/1.7-private-app-exposure`

## Next Task
Prompt 1.8: Health Checks (depends on this)