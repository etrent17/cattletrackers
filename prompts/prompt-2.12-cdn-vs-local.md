# Prompt 2.12: CDN vs Local Assets

## Task
Decide whether Bootstrap and Font Awesome remain CDN dependencies or are pinned and served locally.

## Dependencies
- **Prompt 2.11** (Caddy Security Headers) - CSP depends on this decision

## Context
Current `site/index.html` uses:
- Bootstrap CSS: `https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css`
- Bootstrap JS: `https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js`
- Font Awesome CSS: `https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css`

## Files to Modify
- `site/index.html` (update asset references)
- `site/` (add local assets if chosen)
- `Caddyfile` (CSP updated per decision)

## Requirements

### Option A: Keep CDN (Recommended for simplicity)
**Pros:** Automatic updates, browser caching, reduced bandwidth
**Cons:** External dependency, CSP must allow CDN domains

**Implementation:**
- Keep current CDN links
- Add `integrity` attributes for SRI (Subresource Integrity)
- CSP includes `https://cdn.jsdelivr.net`, `https://cdnjs.cloudflare.com`

```html
<!-- Bootstrap CSS -->
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" 
      integrity="sha384-QWTKZyjpPEjISv5WaRU9OFeRpok6YctnYmDr5pNlyT2bRjXh0JMhjY6hW+ALEwIH" 
      crossorigin="anonymous">

<!-- Font Awesome -->
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css" 
      integrity="sha512-SnH5WK+bZxgPHs44uWIX+LLJAJ9/2PkPKZ5QiAj6Ta86w+fsb2TkcmfRyVX3pBnMFcV7oQPJkl9QevSCWr3W6A==" 
      crossorigin="anonymous" referrerpolicy="no-referrer">

<!-- Bootstrap JS -->
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js" 
        integrity="sha384-YvpcrYf0tY3lHB60NNkmXc5s9fDVZLESaAA55NDzOxhy9GkcIdslK1eN7N6jIeHz" 
        crossorigin="anonymous"></script>
```

### Option B: Serve Locally (Recommended for security/offline)
**Pros:** No external dependencies, works offline, full control, stricter CSP
**Cons:** Manual updates, larger image size, more maintenance

**Implementation:**
1. Download assets to `site/assets/`:
   ```bash
   mkdir -p site/assets/css site/assets/js site/assets/webfonts
   
   # Bootstrap
   curl -o site/assets/css/bootstrap.min.css https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css
   curl -o site/assets/js/bootstrap.bundle.min.js https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js
   
   # Font Awesome
   curl -o site/assets/css/all.min.css https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css
   # Download webfonts from Font Awesome kit or npm package
   ```

2. Update `site/index.html`:
   ```html
   <link rel="stylesheet" href="/assets/css/bootstrap.min.css">
   <link rel="stylesheet" href="/assets/css/all.min.css">
   <script src="/assets/js/bootstrap.bundle.min.js"></script>
   ```

3. Update CSP (stricter - no CDN domains):
   ```caddyfile
   Content-Security-Policy "
       default-src 'self';
       script-src 'self';
       style-src 'self' 'unsafe-inline';  # Bootstrap still uses some inline styles
       font-src 'self';
       img-src 'self' data:;
       connect-src 'self';
       frame-ancestors 'none';
       base-uri 'self';
       form-action 'self';
   "
   ```

### Decision Criteria
Choose based on:
- **Security requirements**: Local preferred for high-security
- **Offline capability**: Local required for true offline
- **Maintenance capacity**: CDN easier to maintain
- **Performance**: CDN often faster due to geographic distribution

**Recommendation:** Start with **Option A (CDN with SRI)** for faster deployment, document Option B for future hardening.

## Acceptance Criteria
- [ ] Decision documented in prompt or code comments
- [ ] If CDN: SRI integrity attributes added to all external resources
- [ ] If Local: All assets downloaded and served from `site/assets/`
- [ ] CSP updated to match decision (Prompt 2.11)
- [ ] Site loads correctly with chosen approach
- [ ] No mixed content warnings

## Verification Steps
```bash
# If CDN chosen:
# 1. Verify SRI integrity attributes present
grep -n "integrity=" site/index.html
# Should have integrity on all external script/link tags

# 2. Verify CSP allows CDN
curl -I http://localhost/ -H "Host: example.com" | grep -i content-security-policy
# Should include cdn.jsdelivr.net and ccdnjs.cloudflare.com

# 3. Test in browser - no console errors for resource loading

# If Local chosen:
# 1. Verify assets exist
ls -la site/assets/css/ site/assets/js/ site/assets/webfonts/

# 2. Verify local references in HTML
grep -n 'href="/assets/' site/index.html
grep -n 'src="/assets/' site/index.html

# 3. Verify stricter CSP (no CDN domains)
curl -I http://localhost/ -H "Host: example.com" | grep -i content-security-policy
# Should NOT include cdn.jsdelivr.net or cdnjs.cloudflare.com
```

## Branch
`prompt/2.12-cdn-vs-local`

## Next Task
Prompt 2.13: Automated Contact Form Tests (depends on this)

## Decision (2026-12-18)

**Option A: Keep CDN with Subresource Integrity (SRI).**

- Bootstrap 5.3.3 (CSS + JS bundle) from `cdn.jsdelivr.net` and Font Awesome
  6.5.2 from `cdnjs.cloudflare.com` are pinned to exact versions and loaded
  with `integrity` + `crossorigin` attributes. Hashes were verified against
  the live CDN files (sha384/sha512) before being added.
- Rationale: matches the CSP already shipped in Prompt 2.11 (Caddyfile and
  Helmet config in app.js allow exactly these two CDN domains), keeps the
  service-worker CDN caching strategy in `site/service-worker.js`, and is
  the lower-maintenance option. SRI mitigates the main CDN risk (tampered
  assets) by forcing the browser to reject any payload that does not match
  the pinned hash.
- Option B (self-hosted assets under `site/assets/` with a stricter
  `'self'`-only CSP) is documented above as the future hardening path if
  higher security or true offline capability is ever required.
