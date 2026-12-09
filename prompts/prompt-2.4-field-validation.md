# Prompt 2.4: Server-Side Field Validation

## Task
Validate all submitted fields server-side:
- name
- email
- phone
- farm size
- interests
- message

## Dependencies
- **Prompt 2.2** (Contact Form POST /api/contact) - validation middleware already created
- **Prompt 2.3** (Contact Submission Destination)

## Context
- Validation rules already implemented in Prompt 2.2 using `express-validator`
- This prompt enhances/verifies completeness of validation

## Files to Modify
- `routes/contact.js` (verify/enhance validation rules)

## Requirements

### Current Validation (from Prompt 2.2)
```javascript
const contactValidation = [
  body('name').isString().trim().isLength({ min: 1, max: 100 }).withMessage('Name is required (max 100 chars)'),
  body('email').isString().trim().isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('phone').optional({ nullable: true }).isString().trim().isLength({ max: 30 }).withMessage('Phone max 30 chars'),
  body('farmSize').optional({ nullable: true }).isIn(['small', 'medium', 'large', 'very-large']).withMessage('Invalid farm size'),
  body('interests').optional({ nullable: true }).isArray().withMessage('Interests must be an array'),
  body('interests.*').optional().isIn(['calving', 'breeding', 'health', 'reports']).withMessage('Invalid interest'),
  body('message').optional({ nullable: true }).isString().trim().isLength({ max: 2000 }).withMessage('Message max 2000 chars'),
  body('website').optional().isString().custom((val) => {  // Honeypot
    if (val && val.length > 0) throw new Error('Spam detected');
    return true;
  }),
];
```

### Enhancements Needed
1. **Phone format validation** - Add regex for phone numbers
2. **Interest array length** - Limit to max 4 interests
3. **XSS prevention** - Sanitize text inputs (express-validator doesn't sanitize by default, but we use Helmet CSP)
4. **Trim all string inputs** - Already done via `.trim()`

### Enhanced Validation
```javascript
const contactValidation = [
  body('name')
    .isString().trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Name is required (max 100 chars)')
    .escape(), // Sanitize HTML entities
  
  body('email')
    .isString().trim()
    .isEmail().normalizeEmail()
    .withMessage('Valid email is required'),
  
  body('phone')
    .optional({ nullable: true })
    .isString().trim()
    .matches(/^[\d\s\-\+\(\)]{7,30}$/)
    .withMessage('Invalid phone format (7-30 chars: digits, spaces, +, -, parentheses)')
    .isLength({ max: 30 }),
  
  body('farmSize')
    .optional({ nullable: true })
    .isIn(['small', 'medium', 'large', 'very-large'])
    .withMessage('Invalid farm size'),
  
  body('interests')
    .optional({ nullable: true })
    .isArray({ max: 4 })
    .withMessage('Maximum 4 interests allowed'),
  
  body('interests.*')
    .optional()
    .isIn(['calving', 'breeding', 'health', 'reports'])
    .withMessage('Invalid interest'),
  
  body('message')
    .optional({ nullable: true })
    .isString().trim()
    .isLength({ max: 2000 })
    .withMessage('Message max 2000 chars')
    .escape(),
  
  // Honeypot - must be empty
  body('website')
    .optional()
    .isString()
    .custom((val) => {
      if (val && val.length > 0) throw new Error('Spam detected');
      return true;
    }),
];
```

### Frontend Validation (site/landing.js)
Add HTML5 validation attributes to match:
```html
<input type="text" id="name" name="name" required maxlength="100">
<input type="email" id="email" name="email" required>
<input type="tel" id="phone" name="phone" maxlength="30" pattern="[\d\s\-\+\(\)]{7,30}">
<select id="farm-size" name="farm-size">...</select>
<!-- Checkboxes for interests -->
<textarea id="message" name="message" maxlength="2000"></textarea>
<!-- Honeypot: hidden via CSS -->
<input type="text" name="website" tabindex="-1" autocomplete="off" style="display:none;">
```

## Acceptance Criteria
- [ ] All 6 fields validated server-side with appropriate rules
- [ ] Phone format validated with regex
- [ ] Interests array limited to 4 items
- [ ] XSS prevention via `.escape()` on text fields
- [ ] Frontend HTML5 validation matches backend rules
- [ ] Honeypot field present and validated

## Verification Steps
```bash
# 1. Test each validation rule
# Name too long
curl -X POST http://localhost/api/contact -H "Host: example.com" -H "Content-Type: application/json" \
  -d '{"name":"'$(printf 'a%.0s' {1..101})'","email":"test@test.com","website":""}'
# Should return 400 "Name is required (max 100 chars)"

# Invalid email
curl -X POST ... -d '{"name":"Test","email":"invalid","website":""}'
# Should return 400 "Valid email is required"

# Invalid phone
curl -X POST ... -d '{"name":"Test","email":"test@test.com","phone":"abc","website":""}'
# Should return 400 "Invalid phone format"

# Invalid farm size
curl -X POST ... -d '{"name":"Test","email":"test@test.com","farmSize":"huge","website":""}'
# Should return 400 "Invalid farm size"

# Too many interests
curl -X POST ... -d '{"name":"Test","email":"test@test.com","interests":["calving","breeding","health","reports","extra"],"website":""}'
# Should return 400 "Maximum 4 interests allowed"

# Invalid interest
curl -X POST ... -d '{"name":"Test","email":"test@test.com","interests":["invalid"],"website":""}'
# Should return 400 "Invalid interest"

# Message too long
curl -X POST ... -d '{"name":"Test","email":"test@test.com","message":"'$(printf 'a%.0s' {1..2001})'","website":""}'
# Should return 400 "Message max 2000 chars"

# Honeypot triggered
curl -X POST ... -d '{"name":"Test","email":"test@test.com","website":"spam","website":""}'
# Should return 400 "Spam detected"

# 2. Test valid submission passes all validations
curl -X POST ... -d '{"name":"John Doe","email":"john@example.com","phone":"+1-555-123-4567","farmSize":"large","interests":["calving","breeding"],"message":"Hello","website":""}'
# Should return 200 success
```

## Branch
`prompt/2.4-field-validation`

## Next Task
Prompt 2.5: Field Length Limits (depends on this - largely covered, verify)