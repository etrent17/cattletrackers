# Prompt 1.5: Production Compose Configuration

## Task
Convert the example landing Compose override into a documented production Compose configuration.

## Dependencies
- None (first task in Part 1)

## Context
The plan references `deploy/docker-compose.landing.example.yml` from the imported feature branch work. This file doesn't exist in the current main branch. You need to create a production-ready `docker-compose.prod.yml` that:

1. Extends the base `docker-compose.yml` (app + db)
2. Adds Caddy service for ingress
3. Adds cloudflared service for Cloudflare Tunnel
4. Defines proper networks with least-privilege membership
5. Uses environment variables from `.env.example`
6. Includes health checks for all services
7. Configures persistent volumes

## Files to Create/Modify
- **Create**: `docker-compose.prod.yml` (new production Compose file)
- **Reference**: `docker-compose.yml` (base), `.env.example` (variables)

## Requirements

### Services
1. **app** (from base) - no host port published in production
2. **db** (from base) - PostgreSQL with persistent volume
3. **caddy** - Caddy 2 alpine, serves landing site, proxies app, manages TLS
4. **cloudflared** - Cloudflare Tunnel connector

### Networks (least-privilege)
- `caddy-app` - Caddy ↔ App only
- `app-db` - App ↔ Database only
- `caddy-cloudflared` - Cloudflared → Caddy only
- **Caddy must NOT reach PostgreSQL directly**

### Caddy Service
- Image: `caddy:2-alpine`
- Ports: `80:80`, `443:443` (host) - for Cloudflare Tunnel origin
- Volumes:
  - `./Caddyfile:/etc/caddy/Caddyfile:ro`
  - `caddy_data:/data` (certificates)
  - `caddy_config:/config`
  - `./site:/usr/share/caddy:ro` (landing site static files)
- Depends on: `app`
- Networks: `caddy-app`, `caddy-cloudflared`
- Health check: `caddy validate --config /etc/caddy/Caddyfile` or HTTP check

### Cloudflared Service
- Image: `cloudflare/cloudflared:latest`
- Command: `tunnel --no-autoupdate run --token ${CLOUDFLARE_TUNNEL_TOKEN}`
- Networks: `caddy-cloudflared`
- Depends on: `caddy`
- Environment: `CLOUDFLARE_TUNNEL_TOKEN` from `.env`
- Restart: `unless-stopped`

### App Service Overrides (in prod compose)
- Remove `ports` section (no host publication)
- Add `networks: [caddy-app, app-db]`
- Keep `APP_BIND=127.0.0.1` as default via environment

### DB Service Overrides
- Add `networks: [app-db]`

### Volumes
- `pgdata` (from base)
- `caddy_data` (certificates)
- `caddy_config` (config)

## Acceptance Criteria
- [ ] `docker compose -f docker-compose.yml -f docker-compose.prod.yml config` succeeds with `.env` variables
- [ ] All 4 services defined with correct networks
- [ ] No host port published for app service
- [ ] Caddy has access to static site files via volume
- [ ] Cloudflared configured with token from environment
- [ ] Health checks defined for all services
- [ ] Least-privilege network topology enforced

## Verification Steps
```bash
# 1. Validate config
cp .env.example .env
# Edit .env with test values
docker compose -f docker-compose.yml -f docker-compose.prod.yml config

# 2. Build and start
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 3. Check all services healthy
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps

# 4. Verify networks
docker network ls | grep cattletrackers
docker network inspect cattletrackers_caddy-app
docker network inspect cattletrackers_app-db
docker network inspect cattletrackers_caddy-cloudflared

# 5. Verify app not exposed on host
! ss -tlnp | grep :3036  # Should NOT show app port

# 6. Test internal connectivity
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec caddy wget -qO- http://app:3000/api/health
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec app pg_isready -h db -U ${DB_USER}
```

## Branch
`prompt/1.5-production-compose-config`

## Next Task
Prompt 1.6: Caddy Configuration (depends on this)