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

// express-rate-limit v8 with standardHeaders: true sends individual
// `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset` headers.
function remaining(res) {
  const value = res.headers['ratelimit-remaining'];
  assert.ok(value, 'response carries a RateLimit-Remaining header');
  return Number(value);
}

test('with TRUST_PROXY=0, spoofed X-Forwarded-For cannot reset the limiter bucket', async () => {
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

  // The bucket is keyed on the socket address (127.0.0.1 for supertest), so the
  // second XFF value is ignored and remaining keeps decreasing: both batches share
  // one bucket, so the second reads exactly 4 lower than the first.
  for (let n = 0; n < 3; n += 1) {
    await attempt('198.51.100.2').expect(400);
  }
  const afterSecond = remaining(await attempt('198.51.100.2'));

  assert.equal(
    afterSecond,
    afterFirst - 4,
    `expected one shared bucket (remaining ${afterSecond} should be ${afterFirst - 4}, i.e. the spoofed XFF did not reset it)`
  );
});