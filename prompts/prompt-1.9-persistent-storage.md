# Prompt 1.9: Persistent Storage

## Task
Confirm persistent PostgreSQL storage and Caddy data storage. Caddy certificate persistence is required only if the selected origin configuration uses certificates.

## Dependencies
- **Prompt 1.5** (Production Compose Configuration)
- **Prompt 1.8** (Health Checks)

## Context
- PostgreSQL: Already uses `pgdata` volume in base `docker-compose.yml`
- Caddy: Needs `caddy_data` and `caddy_config` volumes for certificate persistence
- Since Cloudflare terminates TLS and Tunnel origin is HTTP, Caddy certificates are NOT required for production
- However, Caddy data volumes should still exist for potential future HTTPS origin configuration

## Files to Modify
- `docker-compose.prod.yml` (verify/add volumes)

## Requirements

### PostgreSQL (Already in base compose - verify)
```yaml
volumes:
  pgdata:
```

### Caddy (Add to docker-compose.prod.yml)
```yaml
services:
  caddy:
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - ./site:/usr/share/caddy:ro
      - caddy_data:/data
      - caddy_config:/config

volumes:
  caddy_data:
  caddy_config:
```

### Volume Verification
- `pgdata` - PostgreSQL data (required)
- `caddy_data` - Caddy certificates/keys (required for HTTPS origin, optional for HTTP origin)
- `caddy_config` - Caddy configuration state (optional but recommended)

## Acceptance Criteria
- [ ] `pgdata` volume defined in base compose (verified)
- [ ] `caddy_data` volume defined in prod compose
- [ ] `caddy_config` volume defined in prod compose
- [ ] Volumes survive container restart
- [ ] Data persists across `docker compose down && docker compose up -d`

## Verification Steps
```bash
# 1. Start stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 2. Verify volumes created
docker volume ls | grep -E "pgdata|caddy_data|caddy_config"

# 3. Write test data to PostgreSQL
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec db psql -U ${DB_USER} -d ${DB_NAME} -c "CREATE TABLE test_persist (id INT); INSERT INTO test_persist VALUES (1);"

# 4. Restart stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml down
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d

# 5. Verify PostgreSQL data persisted
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec db psql -U ${DB_USER} -d ${DB_NAME} -c "SELECT * FROM test_persist;"
# Should return 1 row with value 1

# 6. Verify Caddy volumes exist and have content
docker volume inspect cattletrackers_caddy_data
docker volume inspect cattletrackers_caddy_config

# 7. Clean up test table
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec db psql -U ${DB_USER} -d ${DB_NAME} -c "DROP TABLE test_persist;"
```

## Branch
`prompt/1.9-persistent-storage`

## Next Task
Prompt 1.10: Environment Variables Documentation (depends on this)