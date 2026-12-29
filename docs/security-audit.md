# Security Audit Report

**Date:** 2025-12-17
**Branch:** main
**Commit:** 58f852a (analysis base; §8 and §9 are addenda added 2026-12-29)

---

## Executive Summary

This report identifies security hardening gaps in the Cattle Trackers application, focusing on:
1. **CDN dependencies** without Subresource Integrity (SRI)
2. **Missing security headers** on static assets served by Caddy
3. **Rate limiting gaps** on authenticated API endpoints
4. **Session/cookie configuration** improvements for production

---

## 1. CDN Dependencies (External Resource Risk)

### Current State

| Resource | Source | SRI Hash | Used In |
|----------|--------|----------|---------|
| Bootstrap 5.3.3 CSS | `cdn.jsdelivr.net` | ❌ Missing | `public/index.html`, `public/landing.html` |
| Bootstrap 5.3.3 JS | `cdn.jsdelivr.net` | ❌ Missing | `public/index.html` |
| Font Awesome 6.5.2 CSS | `cdnjs.cloudflare.com` | ✅ Present | `public/index.html`, `public/landing.html`, `site/index.html` |
| OpenStreetMap Tiles | `tile.openstreetmap.org` | N/A (images) | Map feature |

### Risk

- **No SRI on Bootstrap** — if jsdelivr is compromised, malicious CSS/JS executes in users' browsers
- **`unsafe-inline` styles** allowed in CSP (required for inline `<style>` in landing pages)
- CDN connectivity required for first load (offline caches via service worker after first visit)

### Recommendation

**Option A: Add SRI hashes** (quick fix)
```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css"
      integrity="sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH"
      crossorigin="anonymous">
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"
        integrity="sha384-YvpcrYf0tY3lHB60NNkmXc5s9fDVZLESaAA55NDzOxhy9GkcIdslK1eN7N6jIeHz"
        crossorigin="anonymous"></script>
```

**Option B: Self-host** (eliminates CDN risk, improves offline reliability)
```bash
# Copy to public/vendor/ at build time
cp node_modules/bootstrap/dist/css/bootstrap.min.css public/vendor/
cp node_modules/bootstrap/dist/js/bootstrap.bundle.min.js public/vendor/
cp node_modules/@fortawesome/fontawesome-free/css/all.min.css public/vendor/
```

---

## 2. Missing Security Headers (Caddyfile)

### Current State

Caddyfile only sets:
```caddy
header {
    X-Content-Type-Options "nosniff"
    Referrer-Policy "strict-origin-when-cross-origin"
    Permissions-Policy "geolocation=(), microphone=(), camera=()"
}
```

### Missing Headers (Should Add)

| Header | Purpose |
|--------|---------|
| `Content-Security-Policy` | Primary XSS defense — currently only set by Helmet in Express (doesn't cover Caddy-served static assets) |
| `X-Frame-Options: DENY` | Prevent clickjacking |
| `X-XSS-Protection: 0` | Disable legacy XSS auditor |
| `Cross-Origin-Opener-Policy: same-origin` | Isolate browsing context |
| `Cross-Origin-Resource-Policy: same-origin` | Protect resources from speculative execution |

### Critical Gap

**CSP is set by Helmet in Express (`app.js`), not Caddy.** This means:
- CSP applies to `/api/*` and app-served HTML (`/`, `/index.html`, `/login.html`)
- **Static assets served by Caddy** (`/styles.css`, `/landing.html`, `/site/*`) **do NOT get CSP**

### Recommended Caddyfile Addition

```caddy
# Global security headers (applies to all sites)
{
    header {
        # Existing
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
        Permissions-Policy "geolocation=(), microphone=(), camera=()"
        
        # New - add these
        X-Frame-Options "DENY"
        X-XSS-Protection "0"
        Cross-Origin-Opener-Policy "same-origin"
        Cross-Origin-Resource-Policy "same-origin"
        
        # CSP for static assets (match Helmet's policy or stricter)
        # Note: Adjust 'unsafe-inline' if you move inline styles to CSS files
        Content-Security-Policy "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; font-src 'self' https://cdnjs.cloudflare.com; img-src 'self' data: https://tile.openstreetmap.org https://cdn.jsdelivr.net; connect-src 'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com"
    }
}
```

---

## 3. Rate Limiting Gaps

### Current Protection

| Endpoint | Limit | Scope |
|----------|-------|-------|
| Auth endpoints (`/api/auth/*`) | 20 req/15min | Per IP |
| Demo (`/api/auth/demo`) | 10 req/hr | Per IP |
| Password change | 10 req/15min | Per user |
| Contact form | 10 req/hr | Per IP + origin check |
| All other authenticated API routes | 100 req/min | Per user |

### Gap — resolved 2026-12-29

~~No rate limiting on authenticated API endpoints~~ **Resolved:** the global per-user limiter
below is implemented in `app.js` (`apiLimiter`, mounted after the session middleware and
before the routers). It skips unauthenticated requests (the credential and contact routes
carry their own limiters) and honours the `RATE_LIMIT_DISABLED` test switch. Covered by
`test/api/api-rate-limit.test.js`.

### Recommendation (implemented)

Add global rate limiter for authenticated routes:
```javascript
// In app.js, after session middleware
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 100, // 100 requests per minute per user
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `user:${req.session.userId}`, // per-user
  skip: (req) => !req.session.userId, // only authenticated
});
app.use('/api/', apiLimiter); // Apply to all /api/* routes
```

---

## 4. Session/Cookie Hardening

### Current Configuration (`app.js`)

```javascript
cookie: {
  httpOnly: true,
  sameSite: 'lax',        // Consider 'strict' for SPA
  secure: process.env.COOKIE_SECURE === 'true',  // Must be true in prod
  maxAge: 7 * 24 * 60 * 60 * 1000,  // 7 days
}
```

### Recommendations

| Setting | Current | Recommended (Production) |
|---------|---------|--------------------------|
| `COOKIE_SECURE` | `false` (default) | `true` |
| `sameSite` | `'lax'` | `'strict'` (or keep `'lax'` with CSRF tokens) |
| Cookie prefix | None | `__Host-` prefix (requires `secure`, `path=/`, no `domain`) |
| Session regeneration | On password change only | Also on login (already done via `req.session.regenerate()`) |

---

## 5. Production Environment Variables

### Required `.env` Settings for Production

```bash
# .env.production
COOKIE_SECURE=true
HSTS=true
HSTS_MAX_AGE=31536000
DEMO_MODE=false
ALLOW_OPEN_SIGNUP=false
NODE_ENV=production
```

### Caddy/Cloudflare TLS

- **TLS terminated at Cloudflare edge** (not Caddy) — `auto_https off` in Caddyfile
- Cloudflare Tunnel → HTTP to Caddy on private network
- HSTS should be enabled at **both** Cloudflare (edge) and Helmet (application)

---

## 6. Prioritized Action Plan

| Priority | Task | Effort |
|----------|------|--------|
| **P0** | Add CSP headers in Caddyfile for static assets | Low |
| **P0** | Set `COOKIE_SECURE=true`, `HSTS=true` in production `.env` | Low |
| **P0** | Add `X-Frame-Options`, `COOP`, `CORP` headers in Caddy | Low |
| **P1** | Add SRI hashes to Bootstrap CDN links | Low |
| **P1** | ~~Add rate limiting on authenticated API routes (100 req/min/user)~~ **Done 2026-12-29** — global per-user limiter in `app.js` | Medium |
| **P2** | Consider `sameSite: 'strict'` for session cookie | Low |
| **P2** | Add `__Host-` prefix to session cookie name | Low |
| **P3** | Self-host Bootstrap/Font Awesome (eliminate CDN dependency) | Medium |
| **P3** | Move inline `<style>` blocks to CSS files (remove `'unsafe-inline'`) | Medium |

---

## 7. Testing Checklist

After implementing changes:

- [ ] CSP headers present on `/styles.css`, `/landing.html`, `/site/index.html` (curl -I)
- [ ] `X-Frame-Options: DENY` on all responses
- [ ] Session cookie has `Secure`, `HttpOnly`, `SameSite=Strict` (or Lax)
- [x] Rate limiting on authenticated API routes: the 101st request in a minute from a
      signed-in user answers 429 — covered by `test/api/api-rate-limit.test.js`.
- [ ] SRI validation passes in browser DevTools (Network tab → check integrity)
- [ ] Offline functionality still works (service worker caches self-hosted assets)
- [ ] All e2e tests pass (`npm run test:e2e`)

---

## 8. Input Validation (addendum, 2026-12-29)

Oversized auth payloads are rejected before argon2 runs: the shared rules in `lib/validation.js` cap email at 254 characters and password at 128 characters on `/api/auth/login`, `/setup`, `/register` and `/password`, returning a 400 ahead of any hashing or database work. The branch it landed on is merged; this addendum and §9 are on `main`.

---

## 9. Rate limiting on the credential routes (addendum, 2026-12-29)

`/api/auth/login`, `/setup` and `/register` carry two limiters, and a request must pass both:
20 requests per 15 minutes per client IP, and 10 *failed* requests per 15 minutes per submitted
email. The account bucket is keyed on the email after trimming and lowercasing, so case and
whitespace variants cannot mint fresh ones, and successful requests are excluded
(`skipSuccessfulRequests`), so a legitimate user who signs in repeatedly is never locked out.
The second limiter closes the distributed credential-stuffing case that an IP-only limit misses.

Accepted trade-off: because the key is attacker-supplied, an attacker can spend another account's
failed-attempt budget and briefly deny that user's logins. At 10 per 15 minutes this is the
lesser evil against unthrottled stuffing; per-account exponential backoff in the database is the
fix if it ever matters.

Proxy trust is configurable through `TRUST_PROXY` (default `1`, matching the tunnel topology).
Setting it to `0` makes the app ignore `X-Forwarded-For` entirely, so a forged header cannot
reset a limiter bucket — see `docs/deployment.md`.

Both limiters are in memory: they reset on container restart and are not shared between
instances. That is adequate for the current single-container deployment; a shared store is the
next step if the app is ever scaled out.

---

## References

- [MDN: Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP)
- [OWASP: Secure Headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html)
- [SRI Hash Generator](https://www.srihash.org/)
- [Caddy Security Headers](https://caddyserver.com/docs/caddyfile/directives/header)

---

*Report generated from codebase analysis at commit 58f852a; amended by the addenda of 2026-12-29 (§8, §9); §3 and §6 updated 2026-12-29 when the P1 rate limiter landed.*