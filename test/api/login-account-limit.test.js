// Runs with the rate limiter on (see test/api/rate-limit.test.js). A separate file because
// the login limiter's in-memory count would otherwise carry over from the login tests.
process.env.RATE_LIMIT_DISABLED = 'false';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase } = require('../helpers/api');

useDatabase();

// One test, sequential phases: the in-memory limiter store persists across tests within
// the file, and the whole file must stay under the per-IP cap of 20 requests.
test('per-account limiter: 10 failed attempts per 15 minutes per email, then 429', async () => {
  const login = (email) => request(app).post('/api/auth/login').send({ email, password: 'x' });

  // Phase A — the limit. 10 failed attempts for one account reach the handler (401 unknown
  // user); the IP bucket still has room because 10 < 20.
  for (let n = 1; n <= 10; n += 1) {
    const res = await login('stuff@example.com');
    assert.equal(res.status, 401, `attempt ${n} should reach the login check`);
  }

  // The 11th attempt for the same account is blocked by the ACCOUNT limiter even though the
  // IP bucket has room — proven by the account-specific message, not the per-IP default.
  const blocked = await login('stuff@example.com');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error, 'Too many attempts for this account. Please try again later.');
  // The headers must come from the ACCOUNT limiter (limit 10), not the per-IP one
  // (limit 20) — a mere presence check cannot tell which limiter fired, since the
  // per-IP limiter also sets headers on every request it counts.
  assert.equal(blocked.headers['ratelimit-limit'], '10', 'headers come from the account limiter');

  // Phase B — per-account bucketing: a different email on the same IP is not affected.
  await login('other@example.com').expect(401);

  const ACCOUNT_MSG = 'Too many attempts for this account. Please try again later.';

  // Phase C — normalization: case/whitespace variants of the exhausted email share the
  // same bucket. Fails (401) if the keyGenerator ever stops normalizing. The message
  // assertion proves the 429 comes from the account limiter, not some other one.
  const variant = await login('  STUFF@Example.com  ');
  assert.equal(variant.status, 429);
  assert.equal(variant.body.error, ACCOUNT_MSG);

  // Phase D/E — the limiter is shared across credential routes: register and setup reject
  // the exhausted email before their handlers run. Without the wiring these would answer
  // 403 (signup closed / setup done), not 429.
  const reg = await request(app).post('/api/auth/register')
    .send({ email: 'stuff@example.com', password: 'long-enough-pass' });
  assert.equal(reg.status, 429);
  assert.equal(reg.body.error, ACCOUNT_MSG);
  const setup = await request(app).post('/api/auth/setup')
    .send({ email: 'stuff@example.com', password: 'long-enough-pass' });
  assert.equal(setup.status, 429);
  assert.equal(setup.body.error, ACCOUNT_MSG);

  // Phase F — /demo is NOT wired to the account limiter: it answers its own route (404,
  // demo mode is off in tests), not the account 429.
  await request(app).post('/api/auth/demo')
    .send({ email: 'stuff@example.com' }).expect(404);

  // Phase G — a non-string email must not crash the keyGenerator (it runs before
  // validation): the request gets a clean 400 from emailRule, never a 500.
  const bad = await request(app).post('/api/auth/login').send({ email: 123, password: 'x' });
  assert.equal(bad.status, 400);
});