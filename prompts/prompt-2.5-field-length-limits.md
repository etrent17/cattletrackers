# Prompt 2.5: Field Length Limits

## Task
Enforce field length limits and reject malformed input.

## Dependencies
- **Prompt 2.4** (Server-Side Field Validation) - length limits already defined

## Context
- Length limits already enforced in Prompt 2.4 validation rules
- This prompt verifies and ensures malformed input rejection (JSON parsing, oversized payloads)

## Files to Modify
- `app.js` (verify body parser limits)
- `routes/contact.js` (verify validation covers all limits)

## Requirements

### Body Parser Limits (in app.js)
Verify `express.json()` has size limit:
```javascript
// In app.js - already present
app.use(express.json({ limit: '100kb' })); // Limit request body to 100KB
```

### Contact Form Specific Limits (already in validation)
- name: max 100 chars
- email: max 254 (RFC 5321)
- phone: max 30 chars
- farmSize: enum (fixed length)
- interests: max 4 items
- message: max 2000 chars

### Malformed Input Handling
- Invalid JSON: Express returns 400 automatically with `express.json()`
- Oversized payload: Express returns 413 (handled in error middleware in app.js)
- Missing Content-Type: Express returns 400

### Error Middleware (verify in app.js)
```javascript
// Already in app.js - handles body parser errors
if (err.type && err.status >= 400 && err.status < 500) {
  return res.status(err.status).json({ 
    error: err.status === 413 ? 'Request too large' : 'Invalid request body' 
  });
}
```

## Acceptance Criteria
- [ ] `express.json({ limit: '100kb' })` configured in app.js
- [ ] 413 error returns "Request too large" message
- [ ] Invalid JSON returns 400 "Invalid request body"
- [ ] All field length limits enforced (verified in 2.4)
- [ ] No unhandled exceptions on malformed input

## Verification Steps
```bash
# 1. Test oversized payload (>100KB)
# Create 150KB JSON
python3 -c "import json; print(json.dumps({'name':'Test','email':'test@test.com','message':'x'*150000,'website':''}))" > /tmp/large.json
curl -X POST http://localhost/api/contact -H "Host: example.com" -H "Content-Type: application/json" --data @/tmp/large.json
# Should return 413 "Request too large"

# 2. Test invalid JSON
curl -X POST http://localhost/api/contact -H "Host: example.com" -H "Content-Type: application/json" -d '{"name":"Test",}'
# Should return 400 "Invalid request body"

# 3. Test missing Content-Type
curl -X POST http://localhost/api/contact -H "Host: example.com" -d 'name=Test&email=test@test.com'
# Should return 400 (Express default)

# 4. Verify field limits still work (from 2.4)
curl -X POST ... -d '{"name":"'$(printf 'a%.0s' {1..101})'","email":"test@test.com","website":""}'
# Should return 400
```

## Branch
`prompt/2.5-field-length-limits`

## Next Task
Prompt 2.6: Abuse Protection (depends on this)