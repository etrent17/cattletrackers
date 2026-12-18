> **DEPRECATED — DO NOT EXECUTE.** Phase 4 (prompts/4.x) supersedes this Caddy-based procedure with a dedicated Express landing image and the existing Node/Express app. These 3.x instructions are retained for historical reference only.

# Prompt 3.3: Cloudflare Tunnel Validation

## Task
Validate Cloudflare Tunnel configuration:
- Confirm cloudflared placement, Compose network membership, origin scheme, Caddy port
- Add Caddy as tunnel origin
- Route both production hostnames to Caddy
- Do NOT route public landing hostname directly to app container
- Confirm public landing traffic not blocked by auth middleware
- Confirm app cookies work over HTTPS
- Test from external network
- Verify original-client IP propagation
- Check all logs during test

## Dependencies
- **Prompt 3.2** (Staging Validation) - staging works

## Context
- Production uses same architecture as staging but with production domains
- Cloudflare terminates TLS, origin is HTTP to Caddy
- Critical: verify IP propagation chain

## Files to Create/Modify
- `docker-compose.prod.yml` (verify production config)
- `Caddyfile` (verify production config)
- Cloudflare Tunnel configuration (manual)

## Requirements

### 1. Verify Architecture
```
Internet → Cloudflare Edge (TLS) → Cloudflare Tunnel → cloudflared (Compose) → Caddy:80 (Compose) → App:3000
                                                                    ↘ Landing site (static files)
```

### 2. Cloudflare Tunnel Configuration
In Cloudflare Zero Trust Dashboard:
- **Tunnel**: Create "cattletrackers-prod"
- **Ingress Rules**:
  1. `example.com` → `http://caddy:80`
  2. `www.example.com` → `http://caddy:80`
  3. `app.example.com` → `http://caddy:80`
- **No direct route to app container**

### 3. Verify Caddy Origin Scheme
- Caddy listens on port 80 (HTTP) internally
- No HTTPS on Caddy (Cloudflare handles TLS)
- No redirect loops

### 4. IP Propagation Chain
```
Client IP → Cloudflare: CF-Connecting-IP → Caddy: X-Forwarded-For → App: req.ip (trust proxy=1)
```

**Verify in Caddyfile:**
```caddyfile
reverse_proxy app:3000 {
    header_up X-Forwarded-For {remote}
    header_up X-Real-IP {remote}
    header_up X-Forwarded-Proto {scheme}
}
```

**Verify in app.js:**
```javascript
app.set('trust proxy', 1); // Already present
```

**Verify in routes/contact.js:**
```javascript
const clientIp = req.ip; // Should be original client IP
```

### 5. Auth Middleware Check
- Landing site (`example.com`) must NOT require authentication
- App site (`app.example.com`) requires authentication for protected routes
- `/api/contact` on landing site must be accessible without auth

## Acceptance Criteria
- [ ] Cloudflare Tunnel created with correct ingress rules
- [ ] Both production hostnames route to Caddy (not app directly)
- [ ] HTTPS works for `example.com`, `www.example.com`, `app.example.com`
- [ ] Landing page accessible without authentication
- [ ] App login works over HTTPS (secure cookies)
- [ ] Demo flow works over HTTPS
- [ ] Contact form works over HTTPS
- [ ] Client IP correctly propagated to Express (`req.ip`)
- [ ] No redirect loops
- [ ] All service logs clean (no errors)

## Verification Steps
```bash
# 1. Deploy production stack
cp .env.production .env  # With production tunnel token
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 2. Wait for tunnel
sleep 90
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs cloudflared | grep -q "Connection registered"

# 3. Test production HTTPS
curl -f https://example.com/ | grep -q "Cattle Trackers"
curl -I https://example.com/ | grep -q "200 OK"
curl -I https://www.example.com/ | grep -q "301\|308"
curl -f https://app.example.com/api/health
curl -f https://app.example.com/login.html

# 4. Test landing page NOT blocked by auth
curl -f https://example.com/ | grep -q "Cattle Trackers"
# Should NOT redirect to login

# 5. Test app auth works
curl -f https://app.example.com/api/auth/status | jq -e '.authenticated == false'
# Login
curl -X POST https://app.example.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@test.com","password":"password123"}' \
  -c /tmp/cookies.txt \
  | jq -e '.user != null'
# Verify session cookie is Secure
grep -q "Secure" /tmp/cookies.txt && echo "PASS: Cookie is Secure"

# 6. Test demo flow
curl -X POST https://example.com/api/auth/demo \
  -H "Content-Type: application/json" -d '{}' \
  | jq -e '.user != null'

# 7. Test contact form
curl -X POST https://example.com/api/contact \
  -H "Content-Type: application/json" \
  -d '{"name":"Prod Test","email":"prod@test.com","website":""}' \
  | jq -e '.success == true'

# 8. Verify IP propagation
# Add to routes/contact.js temporarily:
# console.log('Contact from IP:', req.ip, 'CF-IP:', req.headers['cf-connecting-ip'], 'XFF:', req.headers['x-forwarded-for']);
# Submit from external network (different IP)
# Check logs: req.ip should match your external IP, NOT Cloudflare/Caddy IPs

# 9. Check logs for errors
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail=200 | grep -i "error\|fail\|panic" && echo "FAIL: Errors in logs" || echo "PASS: Clean logs"

# 10. External network test
# From a different machine/network:
curl -f https://example.com/
curl -f https://app.example.com/api/health
```

## Branch
`prompt/3.3-tunnel-validation`

## Next Task
Prompt 3.4: Production Cutover