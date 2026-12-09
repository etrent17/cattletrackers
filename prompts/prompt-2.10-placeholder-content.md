# Prompt 2.10: Replace Placeholder Content

## Task
Remove or replace placeholder marketing content:
- Fake statistics
- Fake testimonials
- Placeholder telephone number
- Placeholder sales email
- Outdated copyright year

## Dependencies
- **Prompt 2.9** (Verify Production Links)

## Context
Current `site/index.html` (from `public/landing.html`) contains:
- Stats: "5,000+ Active Farms", "100K+ Cattle Tracked", "99.9% Uptime Reliability"
- Testimonials: Sarah M., Mike R., Jennifer L. (fake names/quotes)
- Phone: "(555) 123-4567"
- Email: "sales@cattletrackers.com"
- Copyright: "© 2024 Cattle Trackers"

## Files to Modify
- `site/index.html` (replace all placeholder content)

## Requirements

### Statistics Section
Replace with real data or remove:
```html
<!-- Option A: Real metrics (if available) -->
<div class="stat-number" id="stat-farms">—</div>
<p class="text-muted fw-bold">Active Farms</p>

<div class="stat-number" id="stat-cattle">—</div>
<p class="text-muted fw-bold">Cattle Tracked</p>

<div class="stat-number">99.9%</div>
<p class="text-muted fw-bold">Uptime Reliability</p>

<!-- Load real stats via JS from /api/public/stats (new endpoint) -->
<script>
fetch('/api/public/stats').then(r => r.json()).then(d => {
  document.getElementById('stat-farms').textContent = d.farms.toLocaleString() + '+';
  document.getElementById('stat-cattle').textContent = d.cattle.toLocaleString() + '+';
});
</script>
```

### Testimonials Section
Replace with real testimonials or remove section entirely:
```html
<!-- Option: Remove if no real testimonials -->
<!-- <section id="testimonials" class="py-5 d-none">...</section> -->

<!-- Option: Real testimonials with attribution -->
<div class="col-md-6 col-lg-4">
  <div class="card border-0 shadow-sm h-100">
    <div class="card-body p-4">
      <div class="mb-3 text-warning">★★★★★</div>
      <p class="card-text italic">"Real quote from verified customer."</p>
      <footer class="blockquote-footer mt-3">Real Name, <cite>Real Farm</cite></footer>
    </div>
  </div>
</div>
```

### Contact Information
```html
<div class="text-center mt-5">
  <p class="mb-2"><i class="fas fa-phone me-2"></i>Call us: <a href="tel:+1-XXX-XXX-XXXX" class="text-white">+1-XXX-XXX-XXXX</a></p>
  <p class="mb-0"><i class="fas fa-envelope me-2"></i>Email: <a href="mailto:sales@cattletrackers.com" class="text-white">sales@cattletrackers.com</a></p>
</div>
```

### Copyright Year
```html
<p class="mb-0">&copy; <span id="copyright-year">2024</span> Cattle Trackers. All rights reserved.</p>
<script>document.getElementById('copyright-year').textContent = new Date().getFullYear();</script>
```

### Social Links
Update or remove placeholder social links:
```html
<div class="col-md-6 text-md-end">
  <a href="https://facebook.com/cattletrackers" class="text-white me-3" target="_blank" rel="noopener"><i class="fab fa-facebook fa-lg"></i></a>
  <a href="https://twitter.com/cattletrackers" class="text-white me-3" target="_blank" rel="noopener"><i class="fab fa-twitter fa-lg"></i></a>
  <a href="https://linkedin.com/company/cattletrackers" class="text-white" target="_blank" rel="noopener"><i class="fab fa-linkedin fa-lg"></i></a>
</div>
```

## Acceptance Criteria
- [ ] No fake statistics (removed or replaced with real data)
- [ ] No fake testimonials (removed or replaced with real ones)
- [ ] Phone number is real or removed
- [ ] Email is real or removed
- [ ] Copyright year is dynamic (current year)
- [ ] Social links point to real profiles or removed
- [ ] No "Lorem ipsum" or placeholder text anywhere

## Verification Steps
```bash
# 1. Check for placeholder content
grep -n "5,000+\|100K+\|99.9%" site/index.html
grep -n "Sarah M.\|Mike R.\|Jennifer L." site/index.html
grep -n "555-123-4567" site/index.html
grep -n "sales@cattletrackers.com" site/index.html
grep -n "2024 Cattle Trackers" site/index.html
grep -n "facebook.com/#\|twitter.com/#\|linkedin.com/#" site/index.html

# All should return nothing (replaced)

# 2. Verify dynamic copyright
grep -n "copyright-year" site/index.html
# Should have dynamic year script

# 3. Test in browser
# Open http://localhost/ - verify all content looks real/professional
```

## Branch
`prompt/2.10-placeholder-content`

## Next Task
Prompt 2.11: Caddy Security Headers (depends on this)