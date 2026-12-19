// Landing service tests (Prompt 4.1). No database, SMTP, or network access
// beyond a local mock "app" server for the contact bridge.
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const request = require('supertest');
const { createApp, validateHostname, validateAppBaseUrl, hostWithoutPort } = require('../server');

const LANDING = 'example.test';
const WWW = 'www.example.test';
const APP_BASE = 'https://app.example.test';

// The Prompt 2.11 landing policy from the Caddyfile, compared directive by
// directive (Helmet normalizes ordering and adds stricter defaults such as
// object-src 'none' and script-src-attr 'none', which are allowed).
const EXPECTED_CSP_DIRECTIVES = {
  'default-src': "'self'",
  'script-src': "'self' https://cdn.jsdelivr.net",
  'style-src': "'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com",
  'font-src': "'self' https://cdnjs.cloudflare.com",
  'img-src': "'self' data: https://tile.openstreetmap.org https://cdn.jsdelivr.net",
  'connect-src': "'self' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com",
  'frame-ancestors': "'none'",
  'base-uri': "'self'",
  'form-action': "'self'",
};

function parseCsp(header) {
  const directives = {};
  for (const part of header.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) directives[tokens[0]] = tokens.slice(1).join(' ');
  }
  return directives;
}

function assertLandingCsp(header) {
  const directives = parseCsp(header);
  for (const [name, value] of Object.entries(EXPECTED_CSP_DIRECTIVES)) {
    assert.equal(directives[name], value, `CSP directive ${name}`);
  }
}

function baseConfig(overrides = {}) {
  return {
    landingDomain: LANDING,
    wwwDomain: WWW,
    appBaseUrl: APP_BASE,
    ...overrides,
  };
}

// A minimal stand-in for the main app's /api/contact endpoint. Records every
// request it receives so tests can assert exactly what was (and was not)
// forwarded.
function startMockApp(handler) {
  const received = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const entry = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      received.push(entry);
      const result = handler ? handler(req, entry) : { status: 200, body: { success: true } };
      res.writeHead(result.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result.body));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        received,
        target: `http://127.0.0.1:${port}/api/contact`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

describe('configuration validation', () => {
  test('rejects invalid hostnames', () => {
    assert.throws(() => validateHostname('not a hostname', 'X'), /valid hostname/);
    assert.throws(() => validateHostname('ex ample.com', 'X'), /valid hostname/);
    assert.throws(() => validateHostname(undefined, 'X'), /valid hostname/);
    assert.equal(validateHostname('Example.COM', 'X'), 'example.com');
    // Single-label hostnames are valid (e.g. the docker-compose default and CI smoke test).
    assert.equal(validateHostname('localhost', 'X'), 'localhost');
  });

  test('rejects APP_BASE_URL values that are not a clean origin', () => {
    assert.throws(() => validateAppBaseUrl('app.example.com'), /valid absolute URL/);
    assert.throws(() => validateAppBaseUrl('ftp://app.example.test'), /http or https/);
    assert.throws(() => validateAppBaseUrl('https://user:pass@app.example.test'), /credentials/);
    assert.throws(() => validateAppBaseUrl('https://app.example.test/some/path'), /path, query, or fragment/);
    assert.throws(() => validateAppBaseUrl('https://app.example.test/?x=1'), /path, query, or fragment/);
    assert.equal(validateAppBaseUrl('https://app.example.test'), 'https://app.example.test');
  });

  test('createApp fails fast on bad configuration', () => {
    assert.throws(() => createApp(baseConfig({ landingDomain: 'bad host' })), /LANDING_DOMAIN/);
    assert.throws(() => createApp(baseConfig({ appBaseUrl: 'nope' })), /APP_BASE_URL/);
  });

  test('hostWithoutPort strips only a numeric port suffix', () => {
    assert.equal(hostWithoutPort('Example.TEST:8080'), 'example.test');
    assert.equal(hostWithoutPort(undefined), '');
  });
});

describe('host validation', () => {
  const app = createApp(baseConfig());

  test('serves the canonical landing host (case-insensitive, port tolerated)', async () => {
    await request(app).get('/').set('Host', LANDING).expect(200);
    await request(app).get('/').set('Host', LANDING.toUpperCase()).expect(200);
    await request(app).get('/').set('Host', `${LANDING}:8080`).expect(200);
  });

  test('rejects unknown hosts without serving content', async () => {
    const res = await request(app).get('/').set('Host', 'evil.test').expect(403);
    assert.equal(res.body.error, 'Unknown host');
    const suffix = await request(app).get('/').set('Host', `${LANDING}.evil.test`).expect(403);
    assert.equal(suffix.body.error, 'Unknown host');
  });
});

describe('canonical www redirect', () => {
  const app = createApp(baseConfig());

  test('redirects the www host to the canonical domain, preserving path and query', async () => {
    const res = await request(app)
      .get('/pricing?plan=pro&a=1')
      .set('Host', WWW)
      .expect(301);
    assert.equal(res.headers.location, `https://${LANDING}/pricing?plan=pro&a=1`);
  });

  test('redirects the www root', async () => {
    const res = await request(app).get('/').set('Host', WWW).expect(301);
    assert.equal(res.headers.location, `https://${LANDING}/`);
  });

  test('never builds the redirect target from request-supplied headers', async () => {
    const res = await request(app)
      .get('/x')
      .set('Host', WWW)
      .set('X-Forwarded-Host', 'evil.test')
      .set('Forwarded', 'host=evil.test')
      .expect(301);
    assert.equal(res.headers.location, `https://${LANDING}/x`);
  });

  test('does not redirect when the www and canonical domains are the same host', async () => {
    // Local/CI setups configure both domains to the same value (e.g.
    // "localhost"); redirecting there would loop forever.
    const sameHostApp = createApp(baseConfig({ wwwDomain: LANDING }));
    await request(sameHostApp).get('/').set('Host', LANDING).expect(200);
  });
});

describe('health endpoint', () => {
  const app = createApp(baseConfig());

  test('GET /health returns 200 without touching any database', async () => {
    const res = await request(app).get('/health').set('Host', LANDING).expect(200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  test('GET /health works for container health checks that connect by IP', async () => {
    // The health route is registered before the host allowlist on purpose.
    const res = await request(app).get('/health').set('Host', '127.0.0.1:18081').expect(200);
    assert.deepEqual(res.body, { status: 'ok' });
  });
});

describe('static marketing assets', () => {
  const app = createApp(baseConfig());

  test('serves index.html with the app CTA built from the validated config', async () => {
    const res = await request(app).get('/').set('Host', LANDING).expect(200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.ok(res.text.includes(`href="${APP_BASE}/login.html?demo=true"`));
    assert.ok(res.text.includes(`href="${APP_BASE}/login.html"`));
    assert.ok(!res.text.includes('__APP_BASE_URL__'));
    assert.ok(!res.text.includes('app.example.com'));
  });

  test('serves landing.js and styles.css', async () => {
    await request(app).get('/landing.js').set('Host', LANDING).expect(200);
    await request(app).get('/styles.css').set('Host', LANDING).expect(200);
  });

  test('does not serve the authenticated app UI', async () => {
    await request(app).get('/login.html').set('Host', LANDING).expect(404);
    await request(app).get('/login.css').set('Host', LANDING).expect(404);
    await request(app).get('/service-worker.js').set('Host', LANDING).expect(404);
  });

  test('applies the Prompt 2.11 security-header policy to static responses', async () => {
    const res = await request(app).get('/').set('Host', LANDING).expect(200);
    assertLandingCsp(res.headers['content-security-policy']);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(res.headers['permissions-policy'], 'geolocation=(), microphone=(), camera=(), payment=()');
    // Helmet extras are disabled so the policy matches the Caddyfile exactly.
    assert.equal(res.headers['cross-origin-resource-policy'], undefined);
    assert.equal(res.headers['strict-transport-security'], undefined);
  });
});

describe('contact bridge', () => {
  let mock;
  before(async () => {
    mock = await startMockApp();
  });
  after(async () => {
    await mock.close();
  });
  beforeEach(() => {
    mock.received.length = 0;
  });

  const submission = JSON.stringify({
    name: 'A & B Ranch',
    email: 'owner@example.test',
    interests: ['calving'],
    message: 'Hello',
    website: '',
  });

  test('forwards POST /api/contact to the fixed destination and passes the response through', async () => {
    const app = createApp(baseConfig({ contactTarget: mock.target }));
    const res = await request(app)
      .post('/api/contact')
      .set('Host', LANDING)
      .set('Origin', `https://${LANDING}`)
      .set('Content-Type', 'application/json')
      .send(submission)
      .expect(200);

    assert.deepEqual(res.body, { success: true });
    assert.equal(mock.received.length, 1);
    const fwd = mock.received[0];
    assert.equal(fwd.method, 'POST');
    assert.equal(fwd.url, '/api/contact');
    // Raw body forwarded byte-for-byte so the app's own validation runs on it.
    assert.equal(fwd.body, submission);
    assert.equal(fwd.headers['content-type'], 'application/json');
    // Origin preserved so the app's origin check keeps working.
    assert.equal(fwd.headers.origin, `https://${LANDING}`);
    // The landing policy is applied to the bridged response (single copy).
    assertLandingCsp(res.headers['content-security-policy']);
  });

  test('passes through downstream error statuses and bodies', async () => {
    const failing = await startMockApp(() => ({
      status: 403,
      body: { success: false, error: 'Invalid origin', code: 'INVALID_ORIGIN' },
    }));
    try {
      const app = createApp(baseConfig({ contactTarget: failing.target }));
      const res = await request(app)
        .post('/api/contact')
        .set('Host', LANDING)
        .send(submission)
        .expect(403);
      assert.deepEqual(res.body, { success: false, error: 'Invalid origin', code: 'INVALID_ORIGIN' });
    } finally {
      await failing.close();
    }
  });

  test('rejects every method other than POST on /api/contact', async () => {
    const app = createApp(baseConfig({ contactTarget: mock.target }));
    for (const method of ['get', 'put', 'delete', 'patch', 'head']) {
      const res = await request(app)[method]('/api/contact').set('Host', LANDING);
      assert.equal(res.status, 405, `${method} should be 405`);
      if (method !== 'head') {
        assert.equal(res.headers.allow, 'POST');
        assert.equal(res.body.code, 'METHOD_NOT_ALLOWED');
      }
    }
    assert.equal(mock.received.length, 0);
  });

  test('does not proxy any other path, including app API routes', async () => {
    const app = createApp(baseConfig({ contactTarget: mock.target }));
    await request(app).get('/api/auth/status').set('Host', LANDING).expect(404);
    await request(app).post('/api/auth/status').set('Host', LANDING).send({}).expect(404);
    await request(app).get('/api/auth/demo').set('Host', LANDING).expect(404);
    await request(app).get('/api/public/stats').set('Host', LANDING).expect(404);
    await request(app).post('/api/contact/extra').set('Host', LANDING).send(submission).expect(404);
    assert.equal(mock.received.length, 0);
  });

  test('enforces the body-size limit', async () => {
    const app = createApp(baseConfig({ contactTarget: mock.target, bodyLimit: '1kb' }));
    const big = JSON.stringify({ name: 'x'.repeat(4000), email: 'a@b.test' });
    const res = await request(app)
      .post('/api/contact')
      .set('Host', LANDING)
      .set('Content-Type', 'application/json')
      .send(big)
      .expect(413);
    assert.equal(res.body.code, 'PAYLOAD_TOO_LARGE');
    assert.equal(mock.received.length, 0);
  });

  test('returns 502 when the app destination is unreachable', async () => {
    const app = createApp(baseConfig({ contactTarget: 'http://127.0.0.1:1/api/contact' }));
    const res = await request(app)
      .post('/api/contact')
      .set('Host', LANDING)
      .send(submission)
      .expect(502);
    assert.equal(res.body.code, 'BRIDGE_ERROR');
  });

  test('returns 504 when the app destination does not respond in time', async () => {
    const slow = http.createServer(() => {
      /* never responds */
    });
    await new Promise((r) => slow.listen(0, '127.0.0.1', r));
    try {
      const { port } = slow.address();
      const app = createApp(
        baseConfig({ contactTarget: `http://127.0.0.1:${port}/api/contact`, bridgeTimeoutMs: 150 })
      );
      const res = await request(app)
        .post('/api/contact')
        .set('Host', LANDING)
        .send(submission)
        .expect(504);
      assert.equal(res.body.code, 'BRIDGE_TIMEOUT');
    } finally {
      await new Promise((r) => slow.close(r));
    }
  });
});

describe('client-IP forwarding contract', () => {
  let mock;
  before(async () => {
    mock = await startMockApp();
  });
  after(async () => {
    await mock.close();
  });
  beforeEach(() => {
    mock.received.length = 0;
  });

  test('never trusts client-supplied forwarding headers', async () => {
    const app = createApp(baseConfig({ contactTarget: mock.target }));
    await request(app)
      .post('/api/contact')
      .set('Host', LANDING)
      .set('X-Forwarded-For', '203.0.113.9')
      .set('X-Real-IP', '203.0.113.9')
      .set('CF-Connecting-IP', '203.0.113.9')
      .set('Forwarded', 'for=203.0.113.9')
      .set('Content-Type', 'application/json')
      .send('{"name":"x","email":"a@b.test"}')
      .expect(200);

    assert.equal(mock.received.length, 1);
    const fwd = mock.received[0];
    // X-Forwarded-For is set to the immediate peer (loopback in tests), never
    // the forged value.
    assert.ok(
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(fwd.headers['x-forwarded-for']),
      `expected loopback peer IP, got ${fwd.headers['x-forwarded-for']}`
    );
    assert.notEqual(fwd.headers['x-forwarded-for'], '203.0.113.9');
    assert.equal(fwd.headers['cf-connecting-ip'], undefined);
    assert.equal(fwd.headers['x-real-ip'], undefined);
    assert.equal(fwd.headers.forwarded, undefined);
  });

  test('does not forward cookies or authorization headers', async () => {
    const app = createApp(baseConfig({ contactTarget: mock.target }));
    await request(app)
      .post('/api/contact')
      .set('Host', LANDING)
      .set('Cookie', 'connect.sid=secret')
      .set('Authorization', 'Bearer secret')
      .set('Content-Type', 'application/json')
      .send('{"name":"x","email":"a@b.test"}')
      .expect(200);

    const fwd = mock.received[0];
    assert.equal(fwd.headers.cookie, undefined);
    assert.equal(fwd.headers.authorization, undefined);
  });
});