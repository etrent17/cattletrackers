# Prompt 2.9: Verify Production Links

## Task
Verify the Start Demo and Sign In links point to the production app hostname.

## Dependencies
- **Prompt 1.6** (Caddy Configuration) - app hostname configured
- **Prompt 2.1** (Externalize JS) - landing page JS loaded

## Context
- Landing page served at `example.com` (and `www.example.com` redirect)
- App served at `app.example.com`
- Links in landing page must point to `app.example.com`, not relative paths

## Files to Modify
- `site/index.html` (verify/update links)
- `site/landing.js` (verify demo button logic)

## Requirements

### Links in site/index.html
```html
<!-- Navigation Sign In -->
<a class="btn btn-outline-light btn-sm" href="https://app.example.com/login.html">Sign In</a>

<!-- Hero CTA Buttons -->
<a id="demo-btn" href="https://app.example.com/login.html" class="btn btn-light btn-lg cta-button fw-bold">
  <i class="fas fa-play me-2"></i>Start Free Demo
</a>
<a href="#contact" class="btn btn-outline-light btn-lg cta-button fw-bold">
  <i class="fas fa-envelope me-2"></i>Contact Sales
</a>
```

### Demo Button Logic (site/landing.js)
The demo button currently navigates to `/` (same origin) which triggers auth check and redirects to app if signed in. For production:
- Demo button should go to `https://app.example.com/login.html` (where demo starts)
- OR stay on landing page and use the demo API (which sets session on landing domain, then redirects to app)

**Current implementation in landing.js:**
```javascript
// postDemo() calls /api/auth/demo on SAME ORIGIN (landing domain)
// On success: window.location.replace('/') - goes to landing domain root
// App.js serves landing.html for non-authenticated users on root
```

**Production requirement:** Demo should start on app domain. Options:
1. Change demo button to link directly to `https://app.example.com/login.html?demo=true`
2. Keep current flow but ensure Caddy proxies `/api/auth/demo` to app domain

**Decision:** Since Caddy proxies `app.example.com` to app container, and landing domain has its own `/api/auth/demo` proxy, the demo session would be on landing domain. Better to direct to app domain.

**Update landing.js demo button:**
```javascript
// In setupDemoButton() - change to direct link for production
// OR keep API call but redirect to app domain on success

async function postDemo() {
  const res = await fetch('/api/auth/demo', { ... });
  // ...
  if (data.demoExpired) return handleDemoExpired();
  // Redirect to APP domain, not landing domain
  window.location.replace('https://app.example.com/');
}
```

But the demo session cookie is set on landing domain... This is complex.

**Simpler approach:** Demo button links directly to `https://app.example.com/login.html` with a query param to trigger demo.

Update `site/index.html`:
```html
<a id="demo-btn" href="https://app.example.com/login.html?demo=true" class="btn btn-light btn-lg cta-button fw-bold">
  <i class="fas fa-play me-2"></i>Start Free Demo
</a>
```

And remove the click handler in `landing.js` for demo button (let it navigate naturally).

### Verify All Links
- Navigation "Sign In" → `https://app.example.com/login.html`
- Hero "Start Free Demo" → `https://app.example.com/login.html?demo=true`
- Hero "Contact Sales" → `#contact` (same page anchor)
- Footer social links → update to real URLs or remove

## Acceptance Criteria
- [ ] All app-related links use absolute URLs with `https://app.example.com`
- [ ] Demo button goes to app domain with demo trigger
- [ ] Sign In link goes to app domain login page
- [ ] No relative links that would stay on landing domain for app features
- [ ] Contact anchor link works

## Verification Steps
```bash
# 1. Check HTML links
grep -n 'href=' site/index.html | grep -v '#contact'
# Should show absolute URLs for app links

# 2. Start stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 3. Test landing page
curl -f http://localhost/ -H "Host: example.com" | grep -o 'href="https://app.example.com[^"]*"'
# Should find Sign In and Demo links

# 4. Test demo button navigation (manual browser test)
# Open http://localhost/ - click Demo button - should go to app.example.com/login.html?demo=true

# 5. Verify app domain serves login page
curl -f http://localhost/login.html -H "Host: app.example.com" | grep -q "login"
```

## Branch
`prompt/2.9-verify-links`

## Next Task
Prompt 2.10: Replace Placeholder Content (depends on this)