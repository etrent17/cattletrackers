> **DEPRECATED — DO NOT EXECUTE.** Phase 4 (prompts/4.x) supersedes this Caddy-based procedure with a dedicated Express landing image and the existing Node/Express app. These 3.x instructions are retained for historical reference only.

# Prompt 3.2: Staging Validation

## Task
Staging validation using temporary hostnames and separate Cloudflare Tunnel route before production DNS/routes are changed.

## Dependencies
- **Prompt 3.1** (Local Validation) - passes locally

## Context
- Staging uses real domains but temporary (e.g., `staging.example.com`, `app-staging.example.com`)
- Separate Cloudflare Tunnel route for staging
- Full HTTPS via Cloudflare
- Test all production-like functionality

## Files to Create/Modify
- `docker-compose.staging.yml` (staging overrides)
- `Caddyfile.staging` (staging Caddy config)
- `.env.staging` (staging environment variables)

## Requirements

### Staging Compose Override (`docker-compose.staging.yml`)
```yaml
services:
  caddy:
    volumes:
      - ./Caddyfile.staging:/etc/caddy/Caddyfile:ro
      - ./site:/usr/share/caddy:ro
      - caddy_data:/data
      - caddy_config:/config
    # No host ports - Cloudflare Tunnel connects to private network
    networks:
      - caddy-app
      - caddy-cloudflared
  
  cloudflared:
    environment:
      CLOUDFLARE_TUNNEL_TOKEN: ${STAGING_CLOUDFLARE_TUNNEL_TOKEN}
    networks:
      - caddy-cloudflared
  
  app:
    environment:
      COOKIE_SECURE: "true"
      HSTS: "true"
      HSTS_MAX_AGE: "300"  # Short for testing
      DEMO_MODE: "true"
      APP_BIND: "127.0.0.1"

networks:
  caddy-app:
  app-db:
  caddy-cloudflared:
```

### Staging Caddyfile (`Caddyfile.staging`)
```caddyfile
{
    admin :2019
}

# Staging landing site
staging.example.com {
    root * /usr/share/caddy
    encode gzip zstd
    
    header {
        Content-Security-Policy "..."
        Referrer-Policy "strict-origin-when-cross-origin"
        X-Content-Type-Options "nosniff"
        Permissions-Policy "geolocation=(), microphone=(), camera=()"
        X-Frame-Options "DENY"
    }
    
    file_server { browse off }
    handle /api/contact { reverse_proxy app:3000 }
    respond /health "OK" 200
}

www.staging.example.com {
    redir https://staging.example.com{uri} permanent
}

app-staging.example.com {
    header {
        Content-Security-Policy "..."
        Referrer-Policy "strict-origin-when-cross-origin"
        X-Content-Type-Options "nosniff"
        Permissions-Policy "geolocation=(), microphone=(), camera=()"
        X-Frame-Options "DENY"
    }
    
    reverse_proxy app:3000 {
        header_up Host {host}
        header_up X-Forwarded-Proto {scheme}
        header_up X-Forwarded-For {remote}
        header_up X-Real-IP {remote}
    }
}
```

### Staging Environment (`.env.staging`)
```env
# Staging overrides
COOKIE_SECURE=true
HSTS=true
HSTS_MAX_AGE=300
DEMO_MODE=true
APP_BIND=127.0.0.1
LANDING_DOMAIN=staging.example.com
LANDING_WWW_DOMAIN=www.staging.example.com
APP_DOMAIN=app-staging.example.com
STAGING_CLOUDFLARE_TUNNEL_TOKEN=<staging-tunnel-token>
```

## Cloudflare Tunnel Setup (Manual)
1. Create staging tunnel in Cloudflare Zero Trust
2. Add two hostnames: `staging.example.com`, `app-staging.example.com`
3. Both point to `http://caddy:80` (internal)
4. Get tunnel token → `STAGING_CLOUDFLARE_TUNNEL_TOKEN`

## Acceptance Criteria
- [ ] Staging compose file created
- [ ] Staging Caddyfile configured for staging domains
- [ ] Cloudflare Tunnel created for staging hostnames
- [ ] Stack deploys successfully in staging
- [ ] HTTPS works for both staging domains
- [ ] All functionality tests pass (same as local + HTTPS)
- [ ] Client IP propagation verified through Cloudflare → Caddy → App

## Verification Steps
```bash
# 1. Deploy staging
cp .env.staging .env
# Ensure STAGING_CLOUDFLARE_TUNNEL_TOKEN is set
docker compose -f docker-compose.yml -f docker-compose.staging.yml up -d --build

# 2. Wait for tunnel to connect
sleep 60
docker compose -f docker-compose.yml -f docker-compose.staging.yml logs cloudflared | grep -q "Connection registered" && echo "Tunnel connected"

# 3. Test HTTPS landing
curl -f https://staging.example.com/ | grep -q "Cattle Trackers"
curl -I https://staging.example.com/ | grep -q "200 OK"

# 4. Test www redirect
curl -I https://www.staging.example.com/ | grep -q "301\|308"
curl -I https://www.staging.example.com/ | grep -q "location: https://staging.example.com"

# 5. Test HTTPS app
curl -f https://app-staging.example.com/api/health
curl -f https://app-staging.example.com/login.html

# 6. Test contact form over HTTPS
curl -X POST https://staging.example.com/api/contact \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@test.com","website":""}' \
  | jq -e '.success == true'

# 7. Test demo flow
curl -X POST https://staging.example.com/api/auth/demo \
  -H "Content-Type: application/json" -d '{}' \
  | jq -e '.user != null'

# 8. Verify client IP propagation
# Add logging in routes/contact.js: console.log('IP:', req.ip, 'CF-IP:', req.headers['cf-connecting-ip'])
# Submit form from external network
# Check logs show real client IP, not Cloudflare/Caddy IPs

# 9. Run full test suite
npm run test:api
npm run test:e2e
```

## Branch
`prompt/3.2-staging-validation`

## Next Task
Prompt 3.3: Cloudflare Tunnel Validation