// Acceptance test for TRUST_PROXY=0: the app must ignore X-Forwarded-For entirely,
// so a spoofed header cannot reset the rate-limiter bucket. Each test file runs in
// its own process and app.js reads TRUST_PROXY once at require time, so the value
// must be set before requiring the helper.
process.env.RATE_LIMIT_DISABLED = 'false';
process.env.TRUST_PROXY = '0';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase } = require('../helpers/api');

useDatabase();

test('with TRUST_PROXY=0, spoofed X-Forwarded-For cannot reset the limiter bucket', async () => {
  // A unique invalid email per request keeps the per-account limiter (keyed on email)
  // out of the way, so only the per-IP bucket is exercised. Note: the per-account
  // limiter's RateLimit headers overwrite the per-IP limiter's on every response
  // (same header names, later middleware wins), so this test asserts behavior, not
  // headers.
  let seq = 0;
  const attempt = (xff) =>
    request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', xff)
      .send({ email: `not-an-email-${(seq += 1)}`, password: 'x' });

  // Exhaust the single per-IP bucket (keyed on the socket address, 127.0.0.1 for
  // supertest): 20 requests reach validation (400 — invalid email, counted by the
  // limiter).
  for (let n = 1; n <= 20; n += 1) {
    await attempt('198.51.100.1').expect(400);
  }

  // The 21st is blocked even though it carries a different XFF: with trust proxy 0 the
  // header is ignored, so it cannot reset the bucket.
  const blocked = await attempt('198.51.100.2');
  assert.equal(blocked.status, 429);
  assert.notEqual(
    blocked.body.error,
    'Too many attempts for this account. Please try again later.',
    'blocked by the per-IP limiter, not the per-account one'
  );
});