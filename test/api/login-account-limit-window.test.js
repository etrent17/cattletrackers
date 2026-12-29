// Runs with the rate limiter on. Separate file because it mocks the system clock, which
// must not leak into other files (each file is its own process anyway).
//
// express-rate-limit's MemoryStore resets windows lazily: increment() compares
// Date.now() against the client's resetTime and recycles the bucket when the window has
// passed (verified in dist/index.cjs). Mocking Date therefore controls the window
// without waiting 15 minutes. The two boundary checks also pin the window LENGTH: a
// shorter windowMs would fail the "still blocked just before expiry" check, a longer one
// would fail the "reset just after expiry" check.
process.env.RATE_LIMIT_DISABLED = 'false';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase } = require('../helpers/api');

useDatabase();

const WINDOW_MS = 15 * 60 * 1000; // must match accountLimiter's windowMs in routes/auth.js

test('the per-account bucket resets after the 15-minute window expires', async () => {
  mock.timers.enable({ apis: ['Date'] });
  try {
    const login = (email) => request(app).post('/api/auth/login').send({ email, password: 'x' });

    // Exhaust the bucket: 10 failures reach the handler, the 11th is blocked. t0 is
    // captured right after the first hit, which set resetTime = t_first + WINDOW_MS.
    let t0;
    for (let n = 1; n <= 10; n += 1) {
      const res = await login('window@example.com');
      assert.equal(res.status, 401, `attempt ${n} should reach the login check`);
      if (n === 1) t0 = Date.now();
    }
    await login('window@example.com').expect(429);

    // One second INSIDE the window: still blocked. (t0 is at most a few ms after the
    // first hit, so t0 + WINDOW_MS - 1s is safely before resetTime.)
    mock.timers.setTime(t0 + WINDOW_MS - 1000);
    await login('window@example.com').expect(429);

    // One second PAST expiry: the bucket resets and attempts reach the handler again.
    mock.timers.setTime(t0 + WINDOW_MS + 1000);
    await login('window@example.com').expect(401);
  } finally {
    mock.timers.reset();
  }
});