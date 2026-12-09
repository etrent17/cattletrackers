# Prompt 2.8: Backend-Confirmed Success

## Task
Only show a success message after the backend confirms the submission.

## Dependencies
- **Prompt 2.7** (Explicit Response Codes) - response format standardized

## Context
- Current `site/landing.js` shows success immediately (placeholder behavior)
- Must wait for backend response before showing success

## Files to Modify
- `site/landing.js` (verify implementation waits for backend)

## Requirements

### Current Implementation (from Prompt 2.2)
```javascript
contactForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  // ... collect data ...
  try {
    const res = await fetch('/api/contact', { ... });
    const result = await res.json();
    
    if (res.ok && result.success) {
      showAlert('success', result.message);
      contactForm.reset();
    } else {
      showAlert('danger', result.error || 'Submission failed.');
    }
  } catch (err) {
    showAlert('danger', 'Network error...');
  }
});
```

### Verification Points
1. ✅ `await fetch()` - waits for response
2. ✅ `await res.json()` - parses response body
3. ✅ Checks `res.ok && result.success` - verifies backend confirmation
4. ✅ Only shows success on confirmed success
5. ✅ Shows error for any failure (validation, rate limit, server error)
6. ✅ Network errors caught and handled

### Edge Cases to Handle
- **Network timeout**: Fetch timeout (add AbortController with timeout)
- **Non-JSON response**: Handle gracefully
- **Empty response**: Handle gracefully

### Enhanced Implementation
```javascript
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
    website: '' // Honeypot
  };
  
  // Add timeout (10 seconds)
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  
  try {
    const res = await fetch('/api/contact', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    let result;
    try {
      result = await res.json();
    } catch {
      result = { success: false, error: 'Invalid server response', code: 'INVALID_RESPONSE' };
    }
    
    if (res.ok && result.success) {
      showAlert('success', result.message);
      contactForm.reset();
    } else {
      let message = result.error || 'Submission failed. Please try again.';
      if (result.code === 'RATE_LIMITED') {
        message = `Too many requests. Please wait ${Math.ceil((result.retryAfter || 3600) / 60)} minutes.`;
      } else if (result.code === 'VALIDATION_ERROR' && result.field) {
        const fieldEl = contactForm.querySelector(`[name="${result.field}"]`);
        if (fieldEl) {
          fieldEl.classList.add('is-invalid');
          fieldEl.focus();
        }
      }
      showAlert('danger', message);
    }
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      showAlert('danger', 'Request timed out. Please try again.');
    } else {
      console.error('Contact submission error:', err);
      showAlert('danger', 'Network error. Please check your connection and try again.');
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = originalBtnText;
  }
});
```

## Acceptance Criteria
- [ ] Success message only shown after `res.ok && result.success`
- [ ] Loading state shown during request
- [ ] Button disabled during submission
- [ ] Timeout handling (10 seconds)
- [ ] Non-JSON response handled gracefully
- [ ] Network errors caught and user-friendly message shown
- [ ] Form resets only on confirmed success
- [ ] Validation errors highlight specific field

## Verification Steps
```bash
# 1. Test successful submission shows success after backend response
# Open browser, fill form, submit - verify success appears AFTER network response

# 2. Test loading state
# Submit form - verify button shows spinner and is disabled

# 3. Test timeout (simulate slow backend)
# Temporarily add delay in routes/contact.js: await new Promise(r => setTimeout(r, 15000));
# Submit form - verify timeout message after 10 seconds

# 4. Test network error (stop app container)
docker compose -f docker-compose.yml -f docker-compose.prod.yml stop app
# Submit form - verify "Network error" message
docker compose -f docker-compose.yml -f docker-compose.prod.yml start app

# 5. Test validation error highlights field
# Submit with invalid email - verify email field gets is-invalid class

# 6. Test form only resets on success
# Submit valid - form resets
# Submit invalid - form retains data
```

## Branch
`prompt/2.8-backend-confirmed-success`

## Next Task
Prompt 2.9: Verify Production Links (depends on this)