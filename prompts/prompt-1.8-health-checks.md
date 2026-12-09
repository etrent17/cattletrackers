# Prompt 1.8: Health Checks

## Task
Add or verify health checks for:
- PostgreSQL
- App's `/api/health` endpoint
- Caddy

## Dependencies
- **Prompt 1.5** (Production Compose Configuration)
- **Prompt 1.6** (Caddy Configuration)
- **Prompt 1.7** (Private App Exposure)

## Context
- PostgreSQL: Already has `pg_isready` health check in base `docker-compose.yml`
- App: Already has `/api/health` endpoint and health check in base `docker-compose.yml`
- Caddy: Needs health check added in `docker-compose.prod.yml`
- Cloudflared: Should have health check

## Files to Modify
- `docker-compose.prod.yml` (add health checks for caddy, cloudflared)

## Requirements

### Caddy Health Check
```yaml
services:
  caddy:
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://localhost/health || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 10s
```

### Cloudflared Health Check
```yaml
services:
  cloudflared:
    healthcheck:
      test: ["CMD-SHELL", "cloudflared tunnel info || exit 1"]
      interval: 60s
      timeout: 10s
      retries: 3
      start_period: 30s
```

### Verify Existing Health Checks (Base compose)
Confirm these exist in `docker-compose.yml`:
- **db**: `pg_isready -U "$${POSTGRES_USER}" -d "$${POSTGRES_DB}"`
- **app**: `wget -qO- http://localhost:3000/api/health || exit 1`

### App Health Check Details
The `/api/health` endpoint in `app.js`:
- Runs `SELECT 1` against PostgreSQL with 3-second timeout
- Returns `200 {status: "healthy", database: "up"}` on success
- Returns `503 {status: "unhealthy", database: "down"}` on failure

## Acceptance Criteria
- [ ] Caddy service has health check in `docker-compose.prod.yml`
- [ ] Cloudflared service has health check in `docker-compose.prod.yml`
- [ ] Base compose health checks for db and app are verified intact
- [ ] All health checks pass when stack is running
- [ ] `docker compose ps` shows "healthy" for all services

## Verification Steps
```bash
# 1. Start production stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 2. Wait for health checks to stabilize (60-90 seconds)
sleep 90

# 3. Check all service health status
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
# All services should show "healthy" or "starting"

# 4. Inspect individual health check logs
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs db | grep -i health
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs app | grep -i health
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs caddy | grep -i health
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs cloudflared | grep -i health

# 5. Test health endpoints directly
# PostgreSQL
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec db pg_isready -U ${DB_USER} -d ${DB_NAME}

# App
curl -f http://localhost/api/health -H "Host: app.example.com"
# Should return: {"status":"healthy","database":"up"}

# Caddy
curl -f http://localhost/health
# Should return: OK

# 6. Test unhealthy scenario (stop db)
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop db
sleep 20
curl -f http://localhost/api/health -H "Host: app.example.com"
# Should return 503 with {"status":"unhealthy","database":"down"}
docker compose -f docker-compose.yml -f docker-compose.prod.yml start db
```

## Branch
`prompt/1.8-health-checks`

## Next Task
Prompt 1.9: Persistent Storage (depends on this)