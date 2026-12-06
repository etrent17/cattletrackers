// Static files, the page served at /, security headers and the JSON error handler.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, pool, createUser, signedIn, useDatabase } = require('../helpers/api');

useDatabase();

describe('static files', () => {
  test('serves the app page and the login page', async () => {
    const admin = await signedIn('admin@example.com', { role: 'admin' }); // visitors who are not signed in get other pages at /
    const index = await admin.get('/').expect(200);
    assert.match(index.headers['content-type'], /text\/html/);
    assert.match(index.text, /<title>Cattle Trackers/);
    assert.match(index.text, /id="view-dashboard"/);
    const login = await request(app).get('/login.html').expect(200);
    assert.match(login.text, /id="auth-form"/);
  });

  test('serves the front-end modules under /src as JavaScript', async () => {
    for (const path of ['/src/app.js', '/src/auth.js', '/src/services/CattleService.js']) {
      const res = await request(app).get(path).expect(200);
      assert.match(res.headers['content-type'], /javascript/, path);
    }
  });

  test('does not serve server-side files', async () => {
    for (const path of ['/server.js', '/app.js', '/db.js', '/package.json', '/routes/auth.js', '/.env']) {
      await request(app).get(path).expect(404);
    }
  });
});

describe('fresh installation', () => {
  test('/ and /index.html redirect to /login.html with a 302', async () => {
    for (const path of ['/', '/index.html']) {
      const res = await request(app).get(path).expect(302);
      assert.equal(res.headers.location, '/login.html', path);
    }
  });

  test('the login page and the status endpoint stay reachable', async () => {
    await request(app).get('/login.html').expect(200);
    const status = await request(app).get('/api/auth/status').expect(200);
    assert.equal(status.body.setupRequired, true);
  });

  test('a demo user alone does not count as set up', async () => {
    await pool.query(
      "INSERT INTO users (email, password_hash, role, is_demo) VALUES ('demo-1@example.com', 'x', 'user', true)"
    );
    await request(app).get('/').expect(302).expect('Location', '/login.html');
  });
});

describe('the page at / once an account exists', () => {
  test('visitors who are not signed in get the landing page', async () => {
    await createUser('admin@example.com', { role: 'admin' });
    for (const path of ['/', '/index.html']) {
      const res = await request(app).get(path).expect(200);
      assert.match(res.headers['content-type'], /text\/html/, path);
      assert.match(res.text, /Smart Livestock Management/, path);
      assert.doesNotMatch(res.text, /id="view-dashboard"/, path);
      assert.match(res.headers.vary, /Cookie/i, path);
    }
  });

  test('a signed-in user gets the app, not the landing page', async () => {
    const admin = await signedIn('admin@example.com', { role: 'admin' });
    for (const path of ['/', '/index.html']) {
      const res = await admin.get(path).expect(200);
      assert.match(res.text, /id="view-dashboard"/, path);
      assert.doesNotMatch(res.text, /Smart Livestock Management/, path);
    }
  });

  test('a signed-out browser gets the landing page again', async () => {
    const admin = await signedIn('admin@example.com', { role: 'admin' });
    await admin.post('/api/auth/logout').expect(200);
    const res = await admin.get('/').expect(200);
    assert.match(res.text, /Smart Livestock Management/);
  });

  test('the landing page script is an external file, because the CSP blocks inline scripts', async () => {
    await createUser('admin@example.com', { role: 'admin' });
    const page = await request(app).get('/').expect(200);
    assert.match(page.text, /<script type="module" src="\/landing\.js"><\/script>/);
    assert.doesNotMatch(page.text, /<script(?![^>]*\bsrc=)[^>]*>/);
    const script = await request(app).get('/landing.js').expect(200);
    assert.match(script.headers['content-type'], /javascript/);
  });
});

// The / and /index.html handlers (redirect to setup, landing page) must not touch any other URL.
describe('URLs other than / and /index.html are unaffected by the landing-page handlers', () => {
  async function assertUnaffected(client, state) {
    const login = await client.get('/login.html').expect(200);
    assert.match(login.text, /id="auth-form"/, `${state}: /login.html`);
    assert.doesNotMatch(login.text, /Smart Livestock Management/, `${state}: /login.html`);

    const css = await client.get('/styles.css').expect(200);
    assert.match(css.headers['content-type'], /text\/css/, `${state}: /styles.css`);

    const worker = await client.get('/service-worker.js').expect(200);
    assert.match(worker.headers['content-type'], /javascript/, `${state}: /service-worker.js`);
    assert.match(worker.text, /CACHE_NAME/, `${state}: /service-worker.js`);

    const module = await client.get('/src/app.js').expect(200);
    assert.match(module.headers['content-type'], /javascript/, `${state}: /src/app.js`);

    const status = await client.get('/api/auth/status').expect(200);
    assert.match(status.headers['content-type'], /json/, `${state}: /api/auth/status`);
    await client.get('/api/health').expect(200);
    await client.get('/api/nope').expect(404);

    for (const path of ['/login.html', '/styles.css', '/service-worker.js', '/src/app.js', '/api/auth/status']) {
      const res = await client.get(path);
      assert.ok(!res.headers.vary || !/cookie/i.test(res.headers.vary), `${state}: ${path} must not vary on Cookie`);
    }
  }

  test('on a fresh installation', async () => {
    await assertUnaffected(request(app), 'fresh install');
  });

  test('for a visitor who is not signed in, once an account exists', async () => {
    await createUser('admin@example.com', { role: 'admin' });
    await assertUnaffected(request(app), 'signed out');
  });

  test('for a signed-in user', async () => {
    const admin = await signedIn('admin@example.com', { role: 'admin' });
    await assertUnaffected(admin, 'signed in');
  });
});

describe('security headers', () => {
  test('sends a content security policy limited to self and the two CDNs', async () => {
    const res = await request(app).get('/login.html');
    const csp = res.headers['content-security-policy'];
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self' https:\/\/cdn\.jsdelivr\.net(;|$)/);
    // the service worker fetches the CDN files itself, which connect-src governs (offline editing)
    assert.match(csp, /connect-src 'self' https:\/\/cdn\.jsdelivr\.net https:\/\/cdnjs\.cloudflare\.com(;|$)/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  });

  test('does not send HSTS unless HSTS=true', async () => {
    const res = await request(app).get('/login.html');
    assert.equal(res.headers['strict-transport-security'], undefined);
  });
});

describe('unknown API routes', () => {
  test('return 404', async () => {
    await request(app).get('/api/nope').expect(404);
  });
});
