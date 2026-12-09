# Prompt 2.6: Abuse Protection

## Task
Add abuse protection in the application layer:
- Verified-client-IP rate limiting
- Honeypot or CAPTCHA
- Request-size limits
- Appropriate origin or CSRF protection
- Do not rely on a non-standard Caddy rate-limit module

## Dependencies
- **Prompt 2.2** (Contact Form POST /api/contact) - rate limiter created
- **Prompt 2.4** (Field Validation) - honeypot created
- **Prompt 2.5** (Field Length Limits) - request size limits verified
- **Prompt 1.11** (Network Isolation) - verified client IP propagation

## Context
- Rate limiting: Already implemented in `routes/contact.js` using `express-rate-limit` (10 req/hour per IP)
- Honeypot: Already implemented (`website` field)
- Request size: Already limited via `express.json({ limit: '100kb' })`
- CSRF/Origin: Need to verify same-origin protection
- Client IP: Must verify Cloudflare → Caddy → Express IP propagation

## Files to Modify
- `routes/contact.js` (enhance rate limiting, verify IP)
- `app.js` (verify trust proxy configuration)
- `site/landing.js` (verify same-origin credentials)

## Requirements

### 1. Verified Client IP Propagation
Verify the chain: Cloudflare → Caddy → Express

**Cloudflare provides:** `CF-Connecting-IP` header (original client IP)
**Caddy forwards:** Should pass `X-Forwarded-For` with original IP
**Express trust proxy:** Already set to `1` in `app.js` (`app.set('trust proxy', 1)`)

**Verify in Caddyfile (from Prompt 1.6):**
```caddyfile
reverse_proxy app:3000 {
    header_up X-Forwarded-For {remote}
    header_up X-Real-IP {remote}
    header_up X-Forwarded-Proto {scheme}
}
```

**Enhance in routes/contact.js:** Use `req.ip` (populated by trust proxy)

### 2. Rate Limiting (Already in Prompt 2.2 - verify)
```javascript
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip, // Uses trust proxy IP
  message: { error: 'Too many contact requests. Please try again later.' },
});
```

### 3. Honeypot (Already in Prompt 2.2 - verify)
Hidden `website` field that must be empty.

### 4. CSRF/Origin Protection
Since form submits to same origin (`/api/contact` on landing hostname):
- Browser sends `Origin` header automatically
- Verify `Origin` matches expected landing domain
- Or use `SameSite` cookie protection (session cookie already `sameSite: 'lax'`)

**Add Origin verification to contact route:**
```javascript
function verifyOrigin(req, res, next) {
  const origin = req.headers.origin;
  const allowedOrigins = [
    `https://${process.env.LANDING_DOMAIN}`,
    `https://${process.env.LANDING_WWW_DOMAIN}`,
  ];
  
  // Allow same-origin (no Origin header) or allowed origins
  if (!origin || allowedOrigins.includes(origin)) {
    return next();
  }
  
  return res.status(403).json({ error: 'Invalid origin' });
}

// Add to route: router.post('/', verifyOrigin, contactLimiter, ...)
```

### 5. Additional: CAPTCHA (Optional - if honeypot insufficient)
If required later, add Turnstile/hCaptcha:
- Add `captchaToken` field
- Verify with provider API
- Skip if `CAPTCHA_SECRET` not configured

## Acceptance Criteria
- [ ] Rate limiting uses `req.ip` (verified client IP via trust proxy)
- [ ] Honeypot field (`website`) validated and rejects spam
- [ ] Request size limited to 100KB
- [ ] Origin header verified against allowed landing domains
- [ ] No Caddy rate-limit module used (all in Express)
- [ ] Cloudflare `CF-Connecting-IP` → Caddy `X-Forwarded-For` → Express `req.ip` chain verified

## Verification Steps
```bash
# 1. Test rate limiting (11 requests)
for i in {1..11}; do
  curl -s -X POST http://localhost/api/contact \
    -H "Host: example.com" -H "Content-Type: application/json" \
    -d "{\"name\":\"Test$i\",\"email\":\"test$i@test.com\",\"website\":\"\"}" \
    -w " %{http_code}\n"
done
# 11th should be 429

# 2. Test honeypot
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@test.com","website":"spam"}'
# Should return 400 "Spam detected"

# 3. Test oversized request
python3 -c "import json; print(json.dumps({'name':'Test','email':'test@test.com','message':'x'*150000,'website':''}))" | \
  curl -X POST http://localhost/api/contact -H "Host: example.com" -H "Content-Type: application/json" --data @-
# Should return 413

# 4. Test Origin verification
# Valid origin
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" -H "Content-Type: application/json" \
  -H "Origin: https://example.com" \
  -d '{"name":"Test","email":"test@test.com","website":""}'
# Should succeed

# Invalid origin
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" -H "Content-Type: application/json" \
  -H "Origin: https://evil.com" \
  -d '{"name":"Test","email":"test@test.com","website":""}'
# Should return 403 "Invalid origin"

# 5. Verify IP propagation
# Add temporary logging to routes/contact.js:
# console.log('Client IP:', req.ip, 'Headers:', req.headers['x-forwarded-for'], req.headers['cf-connecting-ip']);
# Submit form and check logs show real client IP, not 127.0.0.1 or tunnel IP
```

## Branch
`prompt/2.6-abuse-protection`

## Next Task
Prompt 2.7: Explicit Response Codes (depends on this)