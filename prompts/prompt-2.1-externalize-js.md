# Prompt 2.1: Externalize Landing JavaScript

## Task
Move inline landing-page JavaScript into an external script.

## Dependencies
- **Prompt 1.6** (Caddy Configuration) - `site/` directory must exist

## Context
- **Already completed**: `public/landing.js` exists and is loaded as ES module in `public/landing.html`
- The plan notes this as a task, but the current codebase already has externalized JS
- Need to verify the same pattern is used in the production `site/` directory

## Files to Verify
- `site/landing.js` (created in Prompt 1.6 from `public/landing.js`)
- `site/index.html` (created in Prompt 1.6 from `public/landing.html`)

## Requirements

### Verify No Inline Scripts in site/index.html
- No `<script>...</script>` blocks with JavaScript code
- No `onclick="..."` or other inline event handlers
- Only `<script type="module" src="/landing.js"></script>` for external module

### Verify CSP Compatibility
The CSP in `app.js` (and to be configured in Caddy per Prompt 2.11) must allow:
```http
Content-Security-Policy: script-src 'self' https://cdn.jsdelivr.net;
```
- `'self'` allows `/landing.js` from same origin
- No `'unsafe-inline'` for scripts

## Acceptance Criteria
- [ ] `site/index.html` has zero inline `<script>` blocks
- [ ] `site/index.html` loads `/landing.js` as ES module
- [ ] `site/landing.js` exists and contains all landing page logic
- [ ] No inline event handlers (`onclick`, `onload`, etc.)
- [ ] CSP `script-src 'self'` allows the script to load

## Verification Steps
```bash
# 1. Check for inline scripts
grep -n "<script>" site/index.html
# Should only show: <script type="module" src="/landing.js"></script>

# 2. Check for inline event handlers
grep -n "on\w*=" site/index.html
# Should return nothing

# 3. Verify landing.js exists and has content
test -f site/landing.js && wc -l site/landing.js

# 4. Test CSP compatibility (start stack first)
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
curl -I http://localhost/ -H "Host: example.com" | grep -i content-security-policy
# Should include: script-src 'self' (and cdn.jsdelivr.net if Prompt 2.12 decides CDN)

# 5. Verify landing.js loads and executes
curl -f http://localhost/landing.js -H "Host: example.com" | head -20
```

## Branch
`prompt/2.1-externalize-js`

## Next Task
Prompt 2.2: Contact Form POST /api/contact (depends on this)