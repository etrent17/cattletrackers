// Companion to login-account-limit.test.js: successful logins must NOT consume the
// per-account bucket (skipSuccessfulRequests). Separate file because the in-memory
// limiter store — and the per-IP bucket — reset per file.
process.env.RATE_LIMIT_DISABLED = 'false';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase, createUser, PASSWORD } = require('../helpers/api');

useDatabase();

test('successful logins do not count against the per-account limit', async () => {
  await createUser('real@example.com');

  // Two successful logins first: if they counted, the failure budget below would be
  // smaller and an earlier failure would be blocked.
  for (let n = 1; n <= 2; n += 1) {
    await request(app).post('/api/auth/login')
      .send({ email: 'real@example.com', password: PASSWORD }).expect(200);
  }

  // The full failure budget is still intact: 10 failures reach the handler (401 — the user
  // exists but the password is wrong), the 11th is blocked.
  for (let n = 1; n <= 10; n += 1) {
    const res = await request(app).post('/api/auth/login')
      .send({ email: 'real@example.com', password: 'wrong-password' });
    assert.equal(res.status, 401, `failure ${n} should reach the login check`);
  }
  const blocked = await request(app).post('/api/auth/login')
    .send({ email: 'real@example.com', password: 'wrong-password' });
  assert.equal(blocked.status, 429);
  assert.equal(
    blocked.body.error,
    'Too many attempts for this account. Please try again later.',
    'blocked by the account limiter, not the per-IP one'
  );
});