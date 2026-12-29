// The other API tests run with RATE_LIMIT_DISABLED=true. Each test file runs in its own
// process, so this one leaves the limiter on to prove the global per-user cap works.
// These tests are also the guard against mount-order breakage: if the session middleware
// ever moves below the limiter, or the limiter is removed, the first test fails.
process.env.RATE_LIMIT_DISABLED = 'false';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase, signedIn } = require('../helpers/api');

useDatabase();

test('a signed-in user is capped at 100 requests per minute', async () => {
  const client = await signedIn('agent@example.com');
  // No skipSuccessfulRequests: the point of the cap is volume, not failures.
  for (let n = 1; n <= 100; n += 1) {
    const res = await client.get('/api/cattle');
    assert.equal(res.status, 200, `request ${n} should succeed`);
  }
  const blocked = await client.get('/api/cattle');
  assert.equal(blocked.status, 429);
  assert.deepEqual(blocked.body, { error: 'Too many requests. Please try again later.' });
  assert.ok(blocked.headers['ratelimit'] || blocked.headers['ratelimit-limit'], 'sends a RateLimit header');
});

test('buckets are per user', async () => {
  const first = await signedIn('agent-one@example.com');
  for (let n = 0; n <= 100; n += 1) await first.get('/api/cattle');
  await first.get('/api/cattle').expect(429);

  // A second signed-in user has their own bucket and is not affected.
  const second = await signedIn('agent-two@example.com');
  await second.get('/api/cattle').expect(200);
});

test('unauthenticated requests are skipped', async () => {
  // The credential routes have their own limiters; the global one must not double-limit them.
  for (let n = 1; n <= 101; n += 1) {
    await request(app).get('/api/auth/status').expect(200);
  }
  // /api/health is registered before the session middleware and never reaches the limiter.
  await request(app).get('/api/health').expect(200);
});