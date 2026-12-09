# Prompt 2.13: Automated Contact Form Tests

## Task
Add automated tests for:
- Valid contact submission
- Invalid contact submission
- Rate limiting
- Failed downstream delivery
- Landing-page link targets

## Dependencies
- **Prompt 2.2** through **2.12** - all contact form functionality complete
- **Prompt 2.12** decision affects CSP tests

## Context
- Test framework: Node.js built-in test runner (`node --test`)
- Test structure: `test/api/`, `test/unit/`, `test/e2e/`
- Supertest for API testing
- Playwright for E2E (already in devDependencies)

## Files to Create/Modify
- `test/api/contact.test.js` (API tests)
- `test/e2e/landing-contact.test.js` (E2E tests - optional)
- `test/unit/contact-validation.test.js` (validation unit tests)

## Requirements

### 1. Unit Tests: Validation Logic (`test/unit/contact-validation.test.js`)
```javascript
import { describe, it, assert } from 'node:test';
import { body, validationResult } from 'express-validator';

describe('Contact Form Validation', () => {
  const validationRules = [
    body('name').isString().trim().isLength({ min: 1, max: 100 }),
    body('email').isString().trim().isEmail().normalizeEmail(),
    body('phone').optional({ nullable: true }).isString().trim().matches(/^[\d\s\-\+\(\)]{7,30}$/),
    body('farmSize').optional({ nullable: true }).isIn(['small', 'medium', 'large', 'very-large']),
    body('interests').optional({ nullable: true }).isArray({ max: 4 }),
    body('interests.*').optional().isIn(['calving', 'breeding', 'health', 'reports']),
    body('message').optional({ nullable: true }).isString().trim().isLength({ max: 2000 }),
    body('website').optional().isString().custom((val) => {
      if (val && val.length > 0) throw new Error('Spam detected');
      return true;
    }),
  ];

  async function runValidation(data) {
    const req = { body: data };
    await Promise.all(validationRules.map(rule => rule.run(req)));
    return validationResult(req);
  }

  it('accepts valid submission', async () => {
    const result = await runValidation({
      name: 'John Doe',
      email: 'john@example.com',
      phone: '+1-555-123-4567',
      farmSize: 'medium',
      interests: ['calving', 'breeding'],
      message: 'Interested in demo',
      website: ''
    });
    assert.strictEqual(result.isEmpty(), true);
  });

  it('rejects missing name', async () => {
    const result = await runValidation({ email: 'test@test.com', website: '' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Name is required/);
  });

  it('rejects invalid email', async () => {
    const result = await runValidation({ name: 'Test', email: 'invalid', website: '' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Valid email/);
  });

  it('rejects invalid phone format', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', phone: 'abc', website: '' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Invalid phone/);
  });

  it('rejects invalid farm size', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', farmSize: 'huge', website: '' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Invalid farm size/);
  });

  it('rejects too many interests', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', interests: ['a','b','c','d','e'], website: '' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Maximum 4/);
  });

  it('rejects invalid interest', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', interests: ['invalid'], website: '' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Invalid interest/);
  });

  it('rejects message too long', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', message: 'x'.repeat(2001), website: '' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Message max 2000/);
  });

  it('rejects honeypot spam', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', website: 'spam' });
    assert.strictEqual(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Spam detected/);
  });
});
```

### 2. API Tests (`test/api/contact.test.js`)
```javascript
import { describe, it, before, after, assert } from 'node:test';
import request from 'supertest';
import { createApp } from '../../app.js'; // Adjust import path
import { pool } from '../../db.js';

let app;
let server;

before(async () => {
  app = createApp();
  server = app.listen(0);
  // Wait for server ready
  await new Promise(r => server.once('listening', r));
});

after(async () => {
  await new Promise(r => server.close(r));
  await pool.end();
});

const baseUrl = '/api/contact';
const validPayload = {
  name: 'Test User',
  email: 'test@example.com',
  phone: '',
  farmSize: 'small',
  interests: ['calving'],
  message: 'Test message',
  website: '' // honeypot
};

describe('POST /api/contact', () => {
  it('returns 200 for valid submission', async () => {
    const res = await request(server)
      .post(baseUrl)
      .set('Host', 'example.com')
      .send(validPayload)
      .expect(200);
    
    assert.strictEqual(res.body.success, true);
    assert.ok(res.body.message);
  });

  it('returns 400 for missing name', async () => {
    const res = await request(server)
      .post(baseUrl)
      .set('Host', 'example.com')
      .send({ ...validPayload, name: '' })
      .expect(400);
    
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.code, 'VALIDATION_ERROR');
    assert.strictEqual(res.body.field, 'name');
  });

  it('returns 400 for invalid email', async () => {
    const res = await request(server)
      .post(baseUrl)
      .set('Host', 'example.com')
      .send({ ...validPayload, email: 'invalid' })
      .expect(400);
    
    assert.strictEqual(res.body.code, 'VALIDATION_ERROR');
    assert.strictEqual(res.body.field, 'email');
  });

  it('returns 400 for honeypot spam', async () => {
    const res = await request(server)
      .post(baseUrl)
      .set('Host', 'example.com')
      .send({ ...validPayload, website: 'spam' })
      .expect(400);
    
    assert.strictEqual(res.body.code, 'SPAM_DETECTED');
  });

  it('returns 429 after rate limit exceeded', async () => {
    // Make 10 requests (limit is 10/hour)
    for (let i = 0; i < 10; i++) {
      await request(server)
        .post(baseUrl)
        .set('Host', 'example.com')
        .send({ ...validPayload, email: `test${i}@example.com` })
        .expect(200);
    }
    
    // 11th should be rate limited
    const res = await request(server)
      .post(baseUrl)
      .set('Host', 'example.com')
      .send({ ...validPayload, email: 'ratelimit@example.com' })
      .expect(429);
    
    assert.strictEqual(res.body.code, 'RATE_LIMITED');
    assert.ok(res.body.retryAfter);
  });

  it('returns 403 for invalid origin', async () => {
    const res = await request(server)
      .post(baseUrl)
      .set('Host', 'example.com')
      .set('Origin', 'https://evil.com')
      .send(validPayload)
      .expect(403);
    
    assert.strictEqual(res.body.code, 'INVALID_ORIGIN');
  });

  it('returns 500 for failed downstream delivery (mock)', async () => {
    // This test requires mocking the email transport
    // Skip if not implemented, or use a test SMTP that fails
    // assert.ok(true, 'Implement with mocked transporter');
  });
});
```

### 3. E2E Tests: Landing Page Links (`test/e2e/landing-links.test.js`)
```javascript
import { test, expect } from '@playwright/test';

test.describe('Landing Page Links', () => {
  test('demo button links to app domain', async ({ page }) => {
    await page.goto('http://localhost:3036/');
    const demoBtn = page.locator('#demo-btn');
    await expect(demoBtn).toHaveAttribute('href', /https:\/\/app\.example\.com/);
  });

  test('sign in link points to app domain', async ({ page }) => {
    await page.goto('http://localhost:3036/');
    const signInLink = page.locator('nav a:has-text("Sign In")');
    await expect(signInLink).toHaveAttribute('href', /https:\/\/app\.example\.com\/login\.html/);
  });

  test('contact anchor link works', async ({ page }) => {
    await page.goto('http://localhost:3036/');
    const contactLink = page.locator('a[href="#contact"]');
    await contactLink.click();
    await expect(page.locator('#contact')).toBeInViewport();
  });
});

test.describe('Contact Form E2E', () => {
  test('valid submission shows success', async ({ page }) => {
    await page.goto('http://localhost:3036/');
    
    await page.fill('#name', 'Test User');
    await page.fill('#email', 'test@example.com');
    await page.selectOption('#farm-size', 'medium');
    await page.check('#interest-calving');
    await page.fill('#message', 'E2E test message');
    
    await page.click('button[type="submit"]');
    
    // Wait for success alert
    await expect(page.locator('.alert-success')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.alert-success')).toContainText('Thank you');
  });

  test('invalid email shows validation error', async ({ page }) => {
    await page.goto('http://localhost:3036/');
    
    await page.fill('#name', 'Test');
    await page.fill('#email', 'invalid-email');
    await page.click('button[type="submit"]');
    
    await expect(page.locator('.alert-danger')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('.alert-danger')).toContainText('Valid email');
  });
});
```

## Acceptance Criteria
- [ ] Unit tests pass for all validation rules
- [ ] API tests pass for all response codes (200, 400, 403, 429, 500)
- [ ] Rate limiting test passes (10 requests allowed, 11th blocked)
- [ ] Origin verification test passes
- [ ] E2E tests verify landing page links point to app domain
- [ ] E2E test for valid contact submission
- [ ] E2E test for invalid submission
- [ ] All tests run via `npm test`

## Verification Steps
```bash
# 1. Run unit tests
npm run test:unit

# 2. Run API tests
npm run test:api

# 3. Run E2E tests (requires running app)
# Start app in test mode
npm run test:e2e

# 4. Run all tests
npm test
# All should pass
```

## Branch
`prompt/2.13-contact-tests`

## Next Task
Prompt 3.1: Local Validation (Part 3)