# Prompt 1.10: Environment Variables Documentation

## Task
Document required environment variables, including:
- Database credentials
- Session secret
- Demo mode
- Cookie security
- Application port
- Production domains

## Dependencies
- **Prompt 1.9** (Persistent Storage)

## Context
- `.env.example` was created with all variables (already committed to main)
- Need to verify all variables are correctly referenced in Compose files
- Need to update `docs/deployment.md` with complete variable reference

## Files to Modify
- `docker-compose.prod.yml` (verify all env vars used)
- `docs/deployment.md` (update environment variables section)
- `.env.example` (verify completeness - already done)

## Requirements

### Verify docker-compose.prod.yml uses all required variables
Check each service environment section:

**app service:**
```yaml
environment:
  PORT: 3000
  NODE_ENV: production
  DATABASE_URL: postgres://${DB_USER}:${DB_PASSWORD}@db:5432/${DB_NAME}
  SESSION_SECRET: ${SESSION_SECRET}
  DEMO_MODE: ${DEMO_MODE:-false}
  COOKIE_SECURE: ${COOKIE_SECURE:-false}
  HSTS: ${HSTS:-false}
  HSTS_MAX_AGE: ${HSTS_MAX_AGE:-31536000}
  APP_BIND: 127.0.0.1
```

**db service:**
```yaml
environment:
  POSTGRES_USER: ${DB_USER}
  POSTGRES_PASSWORD: ${DB_PASSWORD}
  POSTGRES_DB: ${DB_NAME}
```

**caddy service:** (no additional env vars needed - uses Caddyfile with domain placeholders)

**cloudflared service:**
```yaml
environment:
  CLOUDFLARE_TUNNEL_TOKEN: ${CLOUDFLARE_TUNNEL_TOKEN}
```

### Update docs/deployment.md
Add/update "Environment Variables" section with complete table:

```markdown
## Environment Variables

### Required (Application)
| Variable | Description | Example |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | `postgres://user:pass@db:5432/cattletrackers` |
| `SESSION_SECRET` | Session signing secret (32+ chars) | `openssl rand -base64 32` |

### Required (Database - used to build DATABASE_URL)
| Variable | Description | Default |
|---|---|---|
| `DB_USER` | PostgreSQL username | `cattletrackers` |
| `DB_NAME` | PostgreSQL database name | `cattletrackers` |
| `DB_PASSWORD` | PostgreSQL password | `openssl rand -base64 24` |

### Application Settings
| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | No | `3000` | Internal app port |
| `NODE_ENV` | No | `production` | Node environment |
| `DEMO_MODE` | No | `false` | Enable demo button |
| `ALLOW_OPEN_SIGNUP` | No | `false` | Allow public registration |

### HTTPS/Security (Enable ONLY behind HTTPS)
| Variable | Required | Default | Description |
|---|---|---|---|
| `COOKIE_SECURE` | No | `false` | Secure session cookies |
| `HSTS` | No | `false` | Enable HSTS header |
| `HSTS_MAX_AGE` | No | `31536000` | HSTS max age (seconds) |

### Docker Compose Settings
| Variable | Required | Default | Description |
|---|---|---|---|
| `APP_PORT` | No | `3036` | Host port (local dev only) |
| `APP_BIND` | No | `0.0.0.0` | Host bind address (local dev only) |

### Production Domains (for Caddyfile)
| Variable | Required | Default | Description |
|---|---|---|---|
| `LANDING_DOMAIN` | Yes | `example.com` | Public landing domain |
| `LANDING_WWW_DOMAIN` | Yes | `www.example.com` | WWW redirect domain |
| `APP_DOMAIN` | Yes | `app.example.com` | Authenticated app domain |

### Cloudflare Tunnel
| Variable | Required | Description |
|---|---|---|
| `CLOUDFLARE_TUNNEL_TOKEN` | Yes (prod) | Tunnel token from Cloudflare Zero Trust |

### Backup Settings
| Variable | Required | Default | Description |
|---|---|---|---|
| `BACKUP_KEEP` | No | `14` | Number of backups to retain |
| `BACKUP_DIR` | No | `./backups` | Backup directory path |
```

## Acceptance Criteria
- [ ] All variables in `.env.example` are referenced in Compose files
- [ ] No undefined variables in Compose configs
- [ ] `docs/deployment.md` has complete, accurate variable documentation
- [ ] Production vs local-only variables clearly distinguished
- [ ] Security-sensitive variables marked appropriately

## Verification Steps
```bash
# 1. Validate all variables resolve
cp .env.example .env
# Fill in test values for required vars
docker compose -f docker-compose.yml -f docker-compose.prod.yml config > /dev/null && echo "PASS: All vars resolve"

# 2. Check for undefined variables
docker compose -f docker-compose.yml -f docker-compose.prod.yml config 2>&1 | grep -i "undefined\|variable is not set" && echo "FAIL: Undefined vars" || echo "PASS"

# 3. Verify docs/deployment.md has complete table
grep -A50 "## Environment Variables" docs/deployment.md | head -60

# 4. Test with minimal required vars only
cat > .env.test <<'EOF'
DB_USER=test
DB_NAME=test
DB_PASSWORD=testpass
SESSION_SECRET=$(openssl rand -base64 32)
CLOUDFLARE_TUNNEL_TOKEN=dummy
EOF
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.test config > /dev/null && echo "PASS"
```

## Branch
`prompt/1.10-env-vars`

## Next Task
Prompt 1.11: Network Isolation (depends on this)