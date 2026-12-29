// Acceptance test for TRUST_PROXY default (unset -> trust proxy 1, the tunnel topology).
// Each test file runs in its own process and app.js reads TRUST_PROXY once at require
// time, so this file exercises exactly one value: the default.
//
// With trust proxy 1 the X-Forwarded-For value replaces req.ip, so a different XFF
// starts a fresh per-IP rate-limiter bucket. This documents why the deployment rule
// (docs/deployment.md, "Client-IP trust contract") forbids publishing the app port:
// a direct request with a spoofed XFF would reset the limiter.
process.env.RATE_LIMIT_DISABLED = 'false';
delete process.env.TRUST_PROXY; // exercise the default

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase } = require('../helpers/api');

useDatabase();

test('with the default trust proxy, X-Forwarded-For selects the limiter bucket', async () => {
  // A unique invalid email per request keeps the per-account limiter (keyed on email,
  // shared across XFF values) out of the way, so only the per-IP bucket is exercised.
  // Note: the per-account limiter's RateLimit headers overwrite the per-IP limiter's on
  // every response (same header names, later middleware wins), so this test asserts
  // behavior, not headers.
  let seq = 0;
  const attempt = (xff) =>
    request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', xff)
      .send({ email: `not-an-email-${(seq += 1)}`, password: 'x' });

  // Exhaust the per-IP bucket for the first XFF: 20 requests reach validation (400 —
  // invalid email, counted by the limiter), the 21st is blocked by the per-IP limiter.
  for (let n = 1; n <= 20; n += 1) {
    await attempt('198.51.100.1').expect(400);
  }
  const blocked = await attempt('198.51.100.1');
  assert.equal(blocked.status, 429);
  assert.notEqual(
    blocked.body.error,
    'Too many attempts for this account. Please try again later.',
    'blocked by the per-IP limiter, not the per-account one'
  );

  // A different XFF value is trusted (trust proxy 1), so it has a fresh bucket: the
  // request that was just blocked for the first XFF still reaches validation.
  await attempt('198.51.100.2').expect(400);
});