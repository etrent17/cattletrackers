> **DEPRECATED — DO NOT EXECUTE.** Phase 4 (prompts/4.x) supersedes this Caddy-based procedure with a dedicated Express landing image and the existing Node/Express app. These 3.x instructions are retained for historical reference only.

# Prompt 3.1: Local Validation

## Task
Local validation using separate Compose/Caddy inputs:
- HTTP-only hostnames or Caddy internal TLS
- No public ACME requests for example.com
- Test all endpoints and functionality locally

## Dependencies
- **All Part 1 prompts** (1.5-1.11) - deployment architecture complete
- **All Part 2 prompts** (2.1-2.13) - landing page functionality complete

## Context
- Local environment uses `localhost` or `.local` domains
- Caddy configured for local HTTP (no public TLS)
- Use `docker-compose.override.yml` for local overrides
- Must NOT request certificates for `example.com`

## Files to Create/Modify
- `docker-compose.local.yml` (local overrides)
- `Caddyfile.local` (local Caddy config)
- `.env.local` (local environment variables)

## Requirements

### Local Compose Override (`docker-compose.local.yml`)
```yaml
services:
  caddy:
    # Override to use local Caddyfile
    volumes:
      - ./Caddyfile.local:/etc/caddy/Caddyfile:ro
      - ./site:/usr/share/caddy:ro
      - caddy_data:/data
      - caddy_config:/config
    # No port 80/443 on host for local (use different ports)
    ports:
      - "8080:80"
      - "8443:443"
    environment:
      # Disable Cloudflare Tunnel locally
      CLOUDFLARE_TUNNEL_TOKEN: ""
  
  cloudflared:
    # Disable cloudflared locally
    deploy:
      replicas: 0

  app:
    # Use local environment
    environment:
      COOKIE_SECURE: "false"
      HSTS: "false"
      DEMO_MODE: "true"
      APP_BIND: "0.0.0.0"
      APP_PORT: "3036"

networks:
  caddy-app:
  app-db:
  caddy-cloudflared:
```

### Local Caddyfile (`Caddyfile.local`)
```caddyfile
# Local development - HTTP only, no public TLS
{
    admin :2019
    # Use local CA for HTTPS if needed
    # local_certs
}

# Local landing site
localhost:8080 {
    root * /usr/share/caddy
    encode gzip zstd
    
    header {
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
    }
    
    file_server { browse off }
    
    handle /api/contact {
        reverse_proxy app:3000
    }
    
    respond /health "OK" 200
}

# Local app
localhost:8080 {
    # This won't work with same port - use subdomain or path
    # Better: use different ports or host headers
}

# Alternative: Use host headers for local testing
lvh.me:8080 {
    # lvh.me resolves to 127.0.0.1
    root * /usr/share/caddy
    # ... same as above
}

app.lvh.me:8080 {
    reverse_proxy app:3000 {
        header_up Host {host}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

### Local Environment (`.env.local`)
```env
# Local development overrides
APP_PORT=3036
APP_BIND=0.0.0.0
COOKIE_SECURE=false
HSTS=false
DEMO_MODE=true
LANDING_DOMAIN=lvh.me
LANDING_WWW_DOMAIN=www.lvh.me
APP_DOMAIN=app.lvh.me
CLOUDFLARE_TUNNEL_TOKEN=
```

## Acceptance Criteria
- [ ] `docker-compose.local.yml` created with local overrides
- [ ] `Caddyfile.local` serves landing and app on local domains
- [ ] No public ACME certificate requests
- [ ] All services start with `docker compose -f docker-compose.yml -f docker-compose.local.yml up -d`
- [ ] Landing page accessible at `http://lvh.me:8080/`
- [ ] App accessible at `http://app.lvh.me:8080/`
- [ ] Contact form works locally
- [ ] Demo flow works locally
- [ ] HTTPS works if using local Caddy certificates (optional)

## Verification Steps
```bash
# 1. Start local stack
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build

# 2. Wait for health
sleep 30
docker compose -f docker-compose.yml -f docker-compose.local.yml ps

# 3. Test landing page
curl -f http://lvh.me:8080/ | grep -q "Cattle Trackers"
curl -f http://lvh.me:8080/health

# 4. Test www redirect
curl -I http://lvh.me:8080/ -H "Host: www.lvh.me" | grep -q "301\|308"

# 5. Test app
curl -f http://app.lvh.me:8080/api/health
curl -f http://app.lvh.me:8080/login.html

# 6. Test contact form
curl -X POST http://lvh.me:8080/api/contact \
  -H "Host: lvh.me" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@test.com","website":""}' \
  | jq -e '.success == true'

# 7. Test demo flow
curl -X POST http://lvh.me:8080/api/auth/demo \
  -H "Host: lvh.me" \
  -H "Content-Type: application/json" \
  -d '{}' \
  | jq -e '.user != null'

# 8. Verify no public TLS requests
docker compose -f docker-compose.yml -f docker-compose.local.yml logs caddy | grep -i "acme\|letsencrypt" && echo "FAIL: ACME requested" || echo "PASS: No ACME"

# 9. Run automated tests against local
npm run test:api
npm run test:e2e
```

## Branch
`prompt/3.1-local-validation`

## Next Task
Prompt 3.2: Staging Validation