// Acceptance test for TRUST_PROXY default (unset -> trust proxy 1, the tunnel topology).
// Each test file runs in its own process and app.js reads TRUST_PROXY once at require
// time, so this file exercises exactly one value: the default.
//
// With trust proxy 1 the X-Forwarded-For value replaces req.ip, so a different XFF
// starts a fresh rate-limiter bucket. This documents why the deployment rule
// (docs/deployment.md, "Client-IP trust contract") forbids publishing the app port:
// a direct request with a spoofed XFF would reset the limiter.
process.env.RATE_LIMIT_DISABLED = 'false';
delete process.env.TRUST_PROXY; // exercise the default

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase } = require('../helpers/api');

useDatabase();

// express-rate-limit v8 with standardHeaders: true sends individual
// `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset` headers.
function remaining(res) {
  const value = res.headers['ratelimit-remaining'];
  assert.ok(value, 'response carries a RateLimit-Remaining header');
  return Number(value);
}

test('with the default trust proxy, X-Forwarded-For selects the limiter bucket', async () => {
  const attempt = (xff) =>
    request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', xff)
      .send({ email: 'not-an-email', password: 'x' });

  // Invalid email so the request 400s at validation *after* the limiter has counted it.
  for (let n = 0; n < 3; n += 1) {
    await attempt('198.51.100.1').expect(400);
  }
  const afterFirst = remaining(await attempt('198.51.100.1'));

  // A different XFF value is trusted (trust proxy 1), so it starts a fresh bucket:
  // the count restarts at the limit instead of continuing to decrease. Both batches
  // send 4 requests, so a fresh bucket reads the same remaining as the first batch;
  // a shared bucket would be 4 lower.
  for (let n = 0; n < 3; n += 1) {
    await attempt('198.51.100.2').expect(400);
  }
  const afterSecond = remaining(await attempt('198.51.100.2'));

  assert.equal(
    afterSecond,
    afterFirst,
    `expected a fresh bucket for the second XFF (remaining ${afterSecond} should equal ${afterFirst}, not ${afterFirst - 4})`
  );
});