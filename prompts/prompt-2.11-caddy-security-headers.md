# Prompt 2.11: Caddy Security Headers

## Task
Add a restrictive Caddy security policy:
- Content-Security-Policy
- Referrer-Policy
- X-Content-Type-Options
- Permissions-Policy
- HTTPS enforcement

## Dependencies
- **Prompt 1.6** (Caddy Configuration) - base Caddyfile exists
- **Prompt 2.1** (Externalize JS) - no inline scripts
- **Prompt 2.12** (CDN vs Local Assets) - CSP depends on this decision

## Context
- Current Caddyfile has basic headers (X-Content-Type-Options, Referrer-Policy, Permissions-Policy)
- Need full CSP for landing site and app
- CSP must allow external scripts if CDN decision is "CDN"
- HTTPS enforcement via Cloudflare (not Caddy redirect)

## Files to Modify
- `Caddyfile` (enhance headers for all three hostnames)

## Requirements

### Decision Dependency: Prompt 2.12 (CDN vs Local)
**If CDN allowed:** CSP must include `https://cdn.jsdelivr.net`, `https://cdnjs.cloudflare.com`
**If local only:** CSP can be stricter with only `'self'`

### Landing Site CSP (example.com)
```caddyfile
example.com {
    root * /usr/share/caddy
    encode gzip zstd
    
    header {
        # CSP for landing page
        Content-Security-Policy "
            default-src 'self';
            script-src 'self' https://cdn.jsdelivr.net;
            style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com;
            font-src 'self' https://cdnjs.cloudflare.com;
            img-src 'self' data: https://tile.openstreetmap.org https://cdn.jsdelivr.net;
            connect-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com;
            frame-ancestors 'none';
            base-uri 'self';
            form-action 'self';
        "
        Referrer-Policy "strict-origin-when-cross-origin"
        X-Content-Type-Options "nosniff"
        Permissions-Policy "geolocation=(), microphone=(), camera=(), payment=()"
        X-Frame-Options "DENY"
    }
    
    file_server { browse off }
    
    handle /api/contact {
        reverse_proxy app:3000
    }
    
    respond /health "OK" 200
}
```

### App Site CSP (app.example.com)
```caddyfile
app.example.com {
    header {
        # CSP for app - matches app.js Helmet config
        Content-Security-Policy "
            default-src 'self';
            script-src 'self' https://cdn.jsdelivr.net;
            style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com;
            font-src 'self' https://cdnjs.cloudflare.com;
            img-src 'self' data: https://tile.openstreetmap.org https://cdn.jsdelivr.net;
            connect-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com;
            frame-ancestors 'none';
            base-uri 'self';
            form-action 'self';
        "
        Referrer-Policy "strict-origin-when-cross-origin"
        X-Content-Type-Options "nosniff"
        Permissions-Policy "geolocation=(), microphone=(), camera=(), payment=()"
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

### WWW Redirect (minimal headers)
```caddyfile
www.example.com {
    header {
        X-Content-Type-Options "nosniff"
    }
    redir https://example.com{uri} permanent
}
```

### Notes
- **No HTTPS redirect in Caddy**: Cloudflare terminates TLS, origin is HTTP
- **HSTS**: Set via Cloudflare, not Caddy (or via app.js HSTS setting)
- **CSP `upgrade-insecure-requests`**: Not needed since Cloudflare handles HTTPS
- **`unsafe-inline` for styles**: Required for Bootstrap inline styles (or move to external CSS)

## Acceptance Criteria
- [ ] CSP header present on all responses from example.com and app.example.com
- [ ] CSP allows required CDN domains (per Prompt 2.12 decision)
- [ ] No `unsafe-inline` for scripts (landing.js is external module)
- [ ] `Referrer-Policy: strict-origin-when-cross-origin`
- [ ] `X-Content-Type-Options: nosniff`
- [ ] `Permissions-Policy` restrictive
- [ ] `X-Frame-Options: DENY`
- [ ] No Caddy HTTPS redirect (origin is HTTP)

## Verification Steps
```bash
# 1. Start stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 2. Check landing site headers
curl -I http://localhost/ -H "Host: example.com" | grep -i "content-security-policy\|referrer-policy\|x-content-type-options\|permissions-policy\|x-frame-options"

# 3. Check app site headers
curl -I http://localhost/ -H "Host: app.example.com" | grep -i "content-security-policy\|referrer-policy\|x-content-type-options\|permissions-policy\|x-frame-options"

# 4. Verify CSP allows landing.js to load
curl -f http://localhost/landing.js -H "Host: example.com" | head -5

# 5. Verify no inline script violations (check browser console)
# Open http://localhost/ in browser - check Console for CSP violations

# 6. Verify www redirect has minimal headers
curl -I http://localhost/ -H "Host: www.example.com" | grep -i "location:"
# Should redirect to https://example.com/
```

## Branch
`prompt/2.11-caddy-security-headers`

## Next Task
Prompt 2.12: CDN vs Local Assets (depends on this - CSP depends on decision)