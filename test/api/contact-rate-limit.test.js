// A separate test process keeps this endpoint's in-memory limiter isolated.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase, resetMailer } = require('../helpers/contact');

useDatabase();

test('allows 10 contact submissions per IP per hour, then returns 429', async () => {
  const submission = {
    name: 'Ranch Owner',
    email: 'owner@example.com',
  };

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const response = await request(app).post('/api/contact').send(submission);
    assert.equal(response.status, 200, 'submission ' + attempt + ' should be allowed');
  }

  const blocked = await request(app).post('/api/contact').send(submission).expect(429);
  assert.equal(blocked.body.code, 'RATE_LIMITED');
  assert.equal(blocked.body.retryAfter, 3600);
  assert.ok(blocked.headers['ratelimit'] || blocked.headers['ratelimit-limit']);
  resetMailer();
});
