# Prompt 1.11: Network Isolation

## Task
Define explicit network membership and environment variables so the landing/Caddy service receives no database credentials or application secrets.

## Dependencies
- **Prompt 1.5** (Production Compose Configuration)
- **Prompt 1.10** (Environment Variables Documentation)

## Context
- Current plan requires least-privilege networks
- Caddy must NOT reach PostgreSQL directly
- Caddy must NOT receive database credentials or app secrets (SESSION_SECRET, etc.)
- App needs database access
- Cloudflared only needs to reach Caddy

## Files to Modify
- `docker-compose.prod.yml` (verify/enforce network membership and env var isolation)

## Requirements

### Network Topology (verify in docker-compose.prod.yml)
```yaml
networks:
  caddy-app:      # Caddy ↔ App only
    driver: bridge
  app-db:         # App ↔ Database only
    driver: bridge
  caddy-cloudflared:  # Cloudflared → Caddy only
    driver: bridge
```

### Service Network Membership (verify)
```yaml
services:
  caddy:
    networks:
      - caddy-app
      - caddy-cloudflared
    # NO app-db network
    # NO database env vars
    # NO SESSION_SECRET, COOKIE_SECURE, etc.

  app:
    networks:
      - caddy-app
      - app-db
    # Has DATABASE_URL, SESSION_SECRET, etc.

  db:
    networks:
      - app-db
    # Only POSTGRES_* vars

  cloudflared:
    networks:
      - caddy-cloudflared
    # Only CLOUDFLARE_TUNNEL_TOKEN
```

### Environment Variable Isolation (verify)
**Caddy service MUST NOT have:**
- `DATABASE_URL`
- `DB_USER`, `DB_PASSWORD`, `DB_NAME`
- `SESSION_SECRET`
- `COOKIE_SECURE`, `HSTS`, `HSTS_MAX_AGE`
- `DEMO_MODE`, `ALLOW_OPEN_SIGNUP`
- Any app-specific secrets

**Cloudflared service MUST NOT have:**
- Any database credentials
- Any app secrets
- Only `CLOUDFLARE_TUNNEL_TOKEN`

### Caddyfile Domain Handling
Since Caddyfile uses literal domains (`example.com`, `app.example.com`), no environment variable substitution needed in Caddyfile. Domains are configured via Caddyfile directly.

## Acceptance Criteria
- [ ] Three networks defined: `caddy-app`, `app-db`, `caddy-cloudflared`
- [ ] Caddy service only on `caddy-app` and `caddy-cloudflared`
- [ ] App service only on `caddy-app` and `app-db`
- [ ] DB service only on `app-db`
- [ ] Cloudflared service only on `caddy-cloudflared`
- [ ] Caddy service has NO database or app secret environment variables
- [ ] Cloudflared service has ONLY `CLOUDFLARE_TUNNEL_TOKEN`
- [ ] Caddy cannot resolve/connect to `db` hostname
- [ ] Cloudflared cannot resolve/connect to `app` or `db` hostnames

## Verification Steps
```bash
# 1. Start stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 2. Verify network membership
docker network inspect cattletrackers_caddy-app --format '{{range $k, $v := .Containers}}{{$v.Name}} {{end}}'
# Should show: caddy app

docker network inspect cattletrackers_app-db --format '{{range $k, $v := .Containers}}{{$v.Name}} {{end}}'
# Should show: app db

docker network inspect cattletrackers_caddy-cloudflared --format '{{range $k, $v := .Containers}}{{$v.Name}} {{end}}'
# Should show: caddy cloudflared

# 3. Verify Caddy env vars (no secrets)
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec caddy env | grep -E "DB_|SESSION|COOKIE|HSTS|DEMO" && echo "FAIL: Caddy has secrets" || echo "PASS: Caddy clean"

# 4. Verify Cloudflared env vars
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec cloudflared env | grep -v "CLOUDFLARE_TUNNEL_TOKEN" | grep -v "^$" && echo "FAIL: Cloudflared has extra vars" || echo "PASS"

# 5. Test network isolation - Caddy cannot reach DB
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec caddy wget -qO- --timeout=2 http://db:5432 2>&1 | grep -q "failed\|refused\|timeout" && echo "PASS: Caddy cannot reach DB" || echo "FAIL: Caddy can reach DB"

# 6. Test network isolation - Cloudflared cannot reach App
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec cloudflared wget -qO- --timeout=2 http://app:3000 2>&1 | grep -q "failed\|refused\|timeout" && echo "PASS: Cloudflared cannot reach App" || echo "FAIL: Cloudflared can reach App"

# 7. Test network isolation - Cloudflared cannot reach DB
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec cloudflared wget -qO- --timeout=2 http://db:5432 2>&1 | grep -q "failed\|refused\|timeout" && echo "PASS: Cloudflared cannot reach DB" || echo "FAIL: Cloudflared can reach DB"

# 8. Verify App CAN reach DB
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec app pg_isready -h db -U ${DB_USER} && echo "PASS: App reaches DB"

# 9. Verify Caddy CAN reach App
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec caddy wget -qO- http://app:3000/api/health && echo "PASS: Caddy reaches App"
```

## Branch
`prompt/1.11-network-isolation`

## Next Task
Prompt 2.1: Externalize Landing JavaScript (Part 2 - already done, verify only)