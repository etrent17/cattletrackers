# Prompt 1.6: Caddy Configuration

## Task
Configure Caddy to:
- Serve the static landing site
- Redirect www to canonical domain
- Reverse-proxy the app hostname to the app container
- Route public HTTPS traffic through Cloudflare's TLS edge
- Avoid an origin HTTPS redirect loop when the Tunnel origin is HTTP

## Dependencies
- **Prompt 1.5** (Production Compose Configuration) - must be completed and merged first

## Context
- Cloudflare terminates public TLS (HTTPS at edge)
- Tunnel origin is HTTP to Caddy on private network (`http://caddy:80`)
- Caddy must NOT add an origin HTTPS redirect unless HTTPS origin is explicitly configured and redirect-loop testing passes
- Domains: `example.com` (landing), `www.example.com` (redirect), `app.example.com` (app)
- Static landing site files in `./site/` (to be created/copied from `public/landing.html` etc.)

## Files to Create/Modify
- **Create**: `Caddyfile` (production Caddy configuration)
- **Create**: `site/` directory with static landing assets
- **Reference**: `public/landing.html`, `public/landing.js`, `public/styles.css`, `public/service-worker.js`

## Requirements

### Caddyfile Structure
```caddyfile
# Global options
{
    # Disable automatic HTTPS since Cloudflare handles it
    auto_https off
    
    # Admin API for local debugging (optional)
    admin :2019
}

# Landing site - example.com
example.com {
    root * /usr/share/caddy
    encode gzip zstd
    
    # Security headers (see Prompt 2.11 for full CSP)
    header {
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
        Permissions-Policy "geolocation=(), microphone=(), camera=()"
    }
    
    # Serve static files
    file_server {
        browse off
    }
    
    # Proxy /api/contact to app container (see Part 2 for contract)
    handle /api/contact {
        reverse_proxy app:3000
    }
    
    # Health check endpoint for Caddy itself
    respond /health "OK" 200
}

# www redirect
www.example.com {
    redir https://example.com{uri} permanent
}

# App hostname - app.example.com
app.example.com {
    # Trust Cloudflare headers for client IP
    header {
        # Security headers for app
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
        Permissions-Policy "geolocation=(), microphone=(), camera=()"
    }
    
    # Forward to app container via private network
    reverse_proxy app:3000 {
        # Preserve host header for app routing
        header_up Host {host}
        header_up X-Forwarded-Proto {scheme}
        header_up X-Forwarded-For {remote}
        header_up X-Real-IP {remote}
    }
}
```

### Static Site Files (`site/`)
Copy and adapt from `public/`:
- `site/index.html` - from `public/landing.html` (update paths, remove inline styles to CSS)
- `site/landing.js` - from `public/landing.js` (ensure ES module)
- `site/styles.css` - from `public/styles.css` + inline styles from landing.html
- `site/service-worker.js` - from `public/service-worker.js`
- `site/login.html` - from `public/login.html` (for demo fallback links)

**Important**: Update all asset references in HTML to use relative paths or `/` prefix. Remove CDN references if decision in Prompt 2.12 is "local".

### Key Configuration Points
1. **No HTTPS redirect**: Since Cloudflare → Caddy is HTTP, do NOT use `redir https://` in Caddy for the main domains
2. **Header forwarding**: App needs `X-Forwarded-Proto` to know request was HTTPS (for secure cookies)
3. **Client IP**: Forward `X-Forwarded-For` and `X-Real-IP` from Cloudflare through Caddy to app
4. **Health endpoint**: `/health` on landing domain for Caddy health checks

## Acceptance Criteria
- [ ] `Caddyfile` created with all three hostnames configured
- [ ] `site/` directory populated with static assets
- [ ] No HTTPS redirect loops (origin is HTTP)
- [ ] www → canonical redirect works
- [ ] `/api/contact` proxied to app:3000
- [ ] Security headers present on all responses
- [ ] Health endpoint returns 200 OK

## Verification Steps
```bash
# 1. Validate Caddyfile syntax
docker run --rm -v $(pwd)/Caddyfile:/etc/caddy/Caddyfile:ro caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile

# 2. Start stack (after Prompt 1.5 merged)
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 3. Test Caddy health
curl -f http://localhost/health

# 4. Test landing site
curl -I http://localhost/
curl -f http://localhost/ | grep -q "Cattle Trackers"

# 5. Test www redirect
curl -I http://localhost/ -H "Host: www.example.com" | grep -q "301\|308"
curl -I http://localhost/ -H "Host: www.example.com" | grep -q "location: https://example.com"

# 6. Test app proxy
curl -I http://localhost/ -H "Host: app.example.com" | grep -q "200\|302"
curl -f http://localhost/api/health -H "Host: app.example.com"

# 7. Test contact proxy
curl -X POST http://localhost/api/contact -H "Host: example.com" -H "Content-Type: application/json" -d '{"test":true}'

# 8. Verify security headers
curl -I http://localhost/ -H "Host: example.com" | grep -i "x-content-type-options\|referrer-policy\|permissions-policy"
```

## Branch
`prompt/1.6-caddy-config`

## Next Task
Prompt 1.7: Private App Exposure (depends on this)