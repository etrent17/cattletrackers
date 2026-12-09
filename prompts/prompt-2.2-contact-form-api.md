# Prompt 2.2: Contact Form POST /api/contact

## Task
Replace the current contact-form placeholder behavior with the defined same-site `POST /api/contact` contract. The current form only logs data and shows an alert.

## Dependencies
- **Prompt 2.1** (Externalize Landing JavaScript - verified)
- **Prompt 1.6** (Caddy Configuration - `/api/contact` proxy configured)

## Context
- Current `public/landing.js` has placeholder: `console.log('Contact form submitted:', data); alert("Thank you...")`
- Contract: Browser POSTs to `/api/contact` on landing hostname → Caddy proxies to `app:3000/api/contact` → Express handles validation, CSRF, abuse protection, delivery, response codes
- Caddy does NOT implement contact business logic

## Files to Modify
- `site/landing.js` (replace placeholder with real fetch POST)
- `routes/contact.js` (new - create contact form handler)
- `app.js` (register new route)

## Requirements

### 1. Create `routes/contact.js`
```javascript
const express = require('express');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const { pool } = require('../db');

const router = express.Router();

// Rate limiter for contact form (per IP)
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 10, // 10 requests per hour per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many contact requests. Please try again later.' },
  // Trust proxy is set in app.js (trust proxy = 1)
});

// Validation rules
const contactValidation = [
  body('name').isString().trim().isLength({ min: 1, max: 100 }).withMessage('Name is required (max 100 chars)'),
  body('email').isString().trim().isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('phone').optional({ nullable: true }).isString().trim().isLength({ max: 30 }).withMessage('Phone max 30 chars'),
  body('farmSize').optional({ nullable: true }).isIn(['small', 'medium', 'large', 'very-large']).withMessage('Invalid farm size'),
  body('interests').optional({ nullable: true }).isArray().withMessage('Interests must be an array'),
  body('interests.*').optional().isIn(['calving', 'breeding', 'health', 'reports']).withMessage('Invalid interest'),
  body('message').optional({ nullable: true }).isString().trim().isLength({ max: 2000 }).withMessage('Message max 2000 chars'),
  // Honeypot field (should be empty)
  body('website').optional().isString().custom((val) => {
    if (val && val.length > 0) throw new Error('Spam detected');
    return true;
  }),
];

// Validation error handler
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ error: errors.array()[0].msg, field: errors.array()[0].path });
  }
  next();
}

// POST /api/contact
router.post('/', contactLimiter, contactValidation, handleValidation, async (req, res) => {
  const { name, email, phone, farmSize, interests, message } = req.body;
  
  // Get verified client IP (from Cloudflare → Caddy → Express)
  const clientIp = req.ip || req.connection.remoteAddress;
  
  try {
    // TODO: Implement actual delivery (Prompt 2.3)
    // For now, log and return success
    console.log('Contact submission:', { name, email, farmSize, interests, message, clientIp });
    
    // In production: send email, create ticket, webhook, etc.
    // await sendContactEmail({ name, email, phone, farmSize, interests, message });
    
    res.json({ 
      success: true, 
      message: 'Thank you for your interest! We\'ll be in touch soon.' 
    });
  } catch (err) {
    console.error('Contact form error:', err);
    res.status(500).json({ error: 'Failed to process your request. Please try again later.' });
  }
});

module.exports = router;
```

### 2. Register in `app.js`
Add after existing route registrations:
```javascript
app.use('/api/contact', require('./routes/contact'));
```

### 3. Update `site/landing.js` Contact Handler
Replace the placeholder with:
```javascript
// Contact form handling
const contactForm = $('contactForm');
contactForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  const submitBtn = contactForm.querySelector('button[type="submit"]');
  const originalBtnText = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i>Sending...';
  
  // Collect form data
  const formData = new FormData(contactForm);
  const data = {
    name: formData.get('name'),
    email: formData.get('email'),
    phone: formData.get('phone') || '',
    farmSize: formData.get('farm-size') || '',
    interests: [...formData.getAll('interest')],
    message: formData.get('message') || '',
    // Honeypot
    website: ''
  };
  
  try {
    const res = await fetch('/api/contact', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    
    const result = await res.json();
    
    if (res.ok && result.success) {
      // Show success message
      showAlert('success', result.message);
      contactForm.reset();
    } else {
      // Show validation/error message
      showAlert('danger', result.error || 'Submission failed. Please try again.');
    }
  } catch (err) {
    console.error('Contact submission error:', err);
    showAlert('danger', 'Network error. Please check your connection and try again.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalBtnText;
  }
});

function showAlert(type, message) {
  // Remove existing alerts
  const existing = contactForm.querySelector('.alert');
  if (existing) existing.remove();
  
  const alert = document.createElement('div');
  alert.className = `alert alert-${type} alert-dismissible fade show mt-3`;
  alert.role = 'alert';
  alert.innerHTML = `${message}<button type="button" class="btn-close" data-bs-dismiss="alert"></button>`;
  contactForm.prepend(alert);
}
```

## Acceptance Criteria
- [ ] `routes/contact.js` created with rate limiting, validation, honeypot
- [ ] Route registered in `app.js` as `/api/contact`
- [ ] `site/landing.js` uses `fetch` to POST to `/api/contact`
- [ ] Form shows loading state during submission
- [ ] Success/error messages displayed via Bootstrap alerts
- [ ] Form resets on success
- [ ] Honeypot field (`website`) included in form (hidden via CSS)

## Verification Steps
```bash
# 1. Start stack
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build

# 2. Test valid submission
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User","email":"test@example.com","phone":"","farmSize":"small","interests":["calving"],"message":"Test message","website":""}'
# Should return 200 with success message

# 3. Test validation - missing name
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com"}'
# Should return 400 with "Name is required"

# 4. Test validation - invalid email
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"not-an-email"}'
# Should return 400 with "Valid email is required"

# 5. Test honeypot - spam detection
curl -X POST http://localhost/api/contact \
  -H "Host: example.com" \
  -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@example.com","website":"spam"}'
# Should return 400 with "Spam detected"

# 6. Test rate limiting (make 11 requests quickly)
for i in {1..11}; do
  curl -s -X POST http://localhost/api/contact \
    -H "Host: example.com" \
    -H "Content-Type: application/json" \
    -d "{\"name\":\"Test$i\",\"email\":\"test$i@example.com\",\"website\":\"\"}" \
    -w " %{http_code}\n"
done
# 11th request should return 429

# 7. Test from landing page (browser simulation)
# Open http://localhost/ in browser, fill form, submit
```

## Branch
`prompt/2.2-contact-form-api`

## Next Task
Prompt 2.3: Contact Submission Destination (depends on this)