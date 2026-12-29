// Boundary tests for the shared auth input limits (lib/validation.js): oversized emails and
// passwords must be rejected with a 400 before they reach argon2 or Postgres, and the caps
// must not reject legitimate input at the boundary (254-char email, 128-char password).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, signedIn, useDatabase, PASSWORD } = require('../helpers/api');

useDatabase();

// validator.js caps the local part at 64 characters and each domain label at 63, so a
// format-valid 254-character address needs a multi-label domain. This one is exactly 254.
const EMAIL_254 = 'a@' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.' + 'd'.repeat(63) + '.' + 'e'.repeat(60);
assert.equal(EMAIL_254.length, 254);

describe('POST /api/auth/login input limits', () => {
  test('rejects a 250-character email with the email message, not a 500', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a'.repeat(238) + '@example.com', password: PASSWORD })
      .expect(400);
    assert.equal(res.body.error, 'Enter a valid email');
  });

  test('rejects a 255-character email', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a'.repeat(243) + '@example.com', password: PASSWORD })
      .expect(400);
    assert.equal(res.body.error, 'Enter a valid email');
  });

  test('accepts a format-valid 254-character email (unknown user gets 401, not a length 400)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: EMAIL_254, password: PASSWORD })
      .expect(401);
    assert.equal(res.body.error, 'Invalid email or password');
  });

  test('rejects a 5,000-character password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'x'.repeat(5000) })
      .expect(400);
    assert.equal(res.body.error, 'Enter your password');
  });

  test('rejects a 129-character password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'x'.repeat(129) })
      .expect(400);
    assert.equal(res.body.error, 'Enter your password');
  });

  test('accepts a 128-character password (unknown user gets 401, not a length 400)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'x'.repeat(128) })
      .expect(401);
    assert.equal(res.body.error, 'Invalid email or password');
  });

  test('rejects an empty password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: '' })
      .expect(400);
    assert.equal(res.body.error, 'Enter your password');
  });

  test('rejects an oversized password before argon2 runs', async () => {
    // A successful argon2 verification (or the dummy hash for an unknown user) takes far
    // longer than validation; a pre-hash rejection answers in single-digit milliseconds.
    const started = Date.now();
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'x'.repeat(5000) })
      .expect(400);
    const elapsed = Date.now() - started;
    assert.equal(res.body.error, 'Enter your password');
    assert.ok(elapsed < 1000, `expected a fast rejection, took ${elapsed}ms`);
  });
});

describe('POST /api/auth/setup input limits', () => {
  test('rejects a 250-character email', async () => {
    const res = await request(app)
      .post('/api/auth/setup')
      .send({ email: 'a'.repeat(238) + '@example.com', password: PASSWORD })
      .expect(400);
    assert.equal(res.body.error, 'Enter a valid email');
  });

  test('rejects a 129-character password', async () => {
    const res = await request(app)
      .post('/api/auth/setup')
      .send({ email: 'admin@example.com', password: 'x'.repeat(129) })
      .expect(400);
    assert.equal(res.body.error, 'Password must be 10 to 128 characters');
  });
});

describe('POST /api/auth/password input limits', () => {
  test('rejects a 200-character new password', async () => {
    const client = await signedIn('user@example.com');
    const res = await client
      .post('/api/auth/password')
      .send({ currentPassword: PASSWORD, newPassword: 'x'.repeat(200) })
      .expect(400);
    assert.equal(res.body.error, 'New password must be 10 to 128 characters');
  });
  test('rejects a 5,000-character current password before argon2 runs', async () => {
    const client = await signedIn('user@example.com');
    const started = Date.now();
    const res = await client
      .post('/api/auth/password')
      .send({ currentPassword: 'x'.repeat(5000), newPassword: 'newpassword123' })
      .expect(400);
    const elapsed = Date.now() - started;
    assert.equal(res.body.error, 'Enter your current password');
    assert.ok(elapsed < 1000, `expected a fast rejection, took ${elapsed}ms`);
  });

  test('accepts a 128-character current password at the boundary (fails on value, not length)', async () => {
    const client = await signedIn('user@example.com');
    const res = await client
      .post('/api/auth/password')
      .send({ currentPassword: 'x'.repeat(128), newPassword: 'newpassword123' })
      .expect(400);
    assert.equal(res.body.error, 'Current password is incorrect');
  });
});
describe('POST /api/auth/register input limits', () => {
  // Register returns 403 before the handler when signup is closed, but validate runs
  // before the handler, so the 400s below win either way. Set ALLOW_OPEN_SIGNUP anyway
  // to pin the intent (same pattern auth.test.js uses for DEMO_MODE).
  test('rejects a 250-character email when signup is open', async (t) => {
    process.env.ALLOW_OPEN_SIGNUP = 'true';
    t.after(() => delete process.env.ALLOW_OPEN_SIGNUP);
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'a'.repeat(238) + '@example.com', password: PASSWORD })
      .expect(400);
    assert.equal(res.body.error, 'Enter a valid email');
  });

  test('rejects a 129-character password when signup is open', async (t) => {
    process.env.ALLOW_OPEN_SIGNUP = 'true';
    t.after(() => delete process.env.ALLOW_OPEN_SIGNUP);
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'newuser@example.com', password: 'x'.repeat(129) })
      .expect(400);
    assert.equal(res.body.error, 'Password must be 10 to 128 characters');
  });
});