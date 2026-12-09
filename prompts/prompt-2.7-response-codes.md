# Prompt 2.7: Explicit Response Codes

## Task
Return explicit success, validation-error, rate-limit, and server-error responses.

## Dependencies
- **Prompt 2.2** (Contact Form POST /api/contact) - route structure
- **Prompt 2.6** (Abuse Protection) - rate limiting responses

## Context
- Need consistent response format for all outcomes
- Frontend (landing.js) must handle each response type appropriately

## Files to Modify
- `routes/contact.js` (standardize response format)
- `site/landing.js` (handle all response types)

## Requirements

### Standardized Response Format
```javascript
// Success (200)
{ success: true, message: "Thank you for your interest! We'll be in touch soon." }

// Validation Error (400)
{ success: false, error: "Name is required (max 100 chars)", field: "name", code: "VALIDATION_ERROR" }

// Rate Limit (429)
{ success: false, error: "Too many contact requests. Please try again later.", code: "RATE_LIMITED", retryAfter: 3600 }

// Server Error (500)
{ success: false, error: "Failed to process your request. Please try again later.", code: "SERVER_ERROR" }

// Origin Error (403)
{ success: false, error: "Invalid origin", code: "INVALID_ORIGIN" }

// Spam/Honeypot (400)
{ success: false, error: "Spam detected", code: "SPAM_DETECTED" }
```

### Update `routes/contact.js`
Ensure all responses follow this format:
```javascript
// Validation errors - already handled by handleValidation middleware
// Returns: { error: "message", field: "fieldName" }
// Transform to standard format:
function handleValidation(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    const err = errors.array()[0];
    return res.status(400).json({ 
      success: false, 
      error: err.msg, 
      field: err.path, 
      code: 'VALIDATION_ERROR' 
    });
  }
  next();
}

// Rate limit - customize message format
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Too many contact requests. Please try again later.',
      code: 'RATE_LIMITED',
      retryAfter: 3600,
    });
  },
});

// Success response
res.json({ 
  success: true, 
  message: 'Thank you for your interest! We\'ll be in touch soon.' 
});

// Server error
res.status(500).json({ 
  success: false, 
  error: 'Failed to process your request. Please try again later.', 
  code: 'SERVER_ERROR' 
});
```

### Update `site/landing.js` Handler
```javascript
try {
  const res = await fetch('/api/contact', { ... });
  const result = await res.json();
  
  if (res.ok && result.success) {
    showAlert('success', result.message);
    contactForm.reset();
  } else {
    // Handle specific error codes
    let message = result.error || 'Submission failed. Please try again.';
    if (result.code === 'RATE_LIMITED') {
      message = `Too many requests. Please wait ${Math.ceil((result.retryAfter || 3600) / 60)} minutes.`;
    } else if (result.code === 'VALIDATION_ERROR' && result.field) {
      // Could highlight specific field
      const fieldEl = contactForm.querySelector(`[name="${result.field}"]`);
      if (fieldEl) fieldEl.classList.add('is-invalid');
    }
    showAlert('danger', message);
  }
} catch (err) {
  showAlert('danger', 'Network error. Please check your connection and try again.');
}
```

## Acceptance Criteria
- [ ] All responses include `success: true/false`
- [ ] Success: 200 with `message`
- [ ] Validation error: 400 with `error`, `field`, `code: "VALIDATION_ERROR"`
- [ ] Rate limit: 429 with `error`, `code: "RATE_LIMITED"`, `retryAfter`
- [ ] Server error: 500 with `error`, `code: "SERVER_ERROR"`
- [ ] Origin error: 403 with `error`, `code: "INVALID_ORIGIN"`
- [ ] Spam: 400 with `error`, `code: "SPAM_DETECTED"`
- [ ] Frontend handles all response types appropriately

## Verification Steps
```bash
# 1. Success
curl -X POST http://localhost/api/contact -H "Host: example.com" -H "Content-Type: application/json" \
  -d '{"name":"Test","email":"test@test.com","website":""}' | jq .
# Should have: {"success":true,"message":"..."}

# 2. Validation error
curl -X POST ... -d '{"email":"test@test.com","website":""}' | jq .
# Should have: {"success":false,"error":"Name is required...","field":"name","code":"VALIDATION_ERROR"}

# 3. Rate limit (11th request)
for i in {1..11}; do curl -s -X POST ... -d "{\"name\":\"Test$i\",\"email\":\"test$i@test.com\",\"website\":\"\"}" -w " %{http_code}\n"; done
# 11th: 429 with {"success":false,"code":"RATE_LIMITED","retryAfter":3600}

# 4. Server error (simulate by breaking email config temporarily)
# Should return 500 with {"success":false,"code":"SERVER_ERROR"}

# 5. Invalid origin
curl -X POST ... -H "Origin: https://evil.com" -d '{"name":"Test","email":"test@test.com","website":""}' | jq .
# Should return 403 with {"success":false,"code":"INVALID_ORIGIN"}

# 6. Spam/honeypot
curl -X POST ... -d '{"name":"Test","email":"test@test.com","website":"spam"}' | jq .
# Should return 400 with {"success":false,"code":"SPAM_DETECTED"}
```

## Branch
`prompt/2.7-response-codes`

## Next Task
Prompt 2.8: Backend-Confirmed Success (depends on this)