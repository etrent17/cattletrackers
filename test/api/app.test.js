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
