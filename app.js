// Builds the Express app without listening, so tests can import it (see test/helpers).
// server.js is the entry point that prepares the database and starts listening.
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const session = require('express-session');
const rateLimit = require('express-rate-limit');
const pgSession = require('connect-pg-simple')(session);
const { pool } = require('./db');

const app = express();

// Number of trusted proxy hops in front of the app (host-managed tunnel = 1).
// 0 (or "false") means never trust X-Forwarded-For: required if the app port is
// ever reachable directly, because a spoofed header would otherwise reset the
// rate limiter. See docs/deployment.md, "Client-IP trust contract".
const trustProxyRaw = process.env.TRUST_PROXY ?? '1';
const trustProxy = trustProxyRaw === 'false' ? false : Number(trustProxyRaw);
if (typeof trustProxy === 'number' && (!Number.isInteger(trustProxy) || trustProxy < 0)) {
  console.error(`TRUST_PROXY must be a non-negative integer or "false", got: ${trustProxyRaw}`);
  process.exit(1);
}
app.set('trust proxy', trustProxy);
if (process.env.NODE_ENV === 'production') {
  console.log(`trust proxy: ${trustProxy === false ? 'false (X-Forwarded-For ignored)' : trustProxy}`);
}

app.use(
  helmet({
    // Strict-Transport-Security: enable with HSTS=true only once the site is served over HTTPS
    hsts: process.env.HSTS === 'true'
      ? { maxAge: Number(process.env.HSTS_MAX_AGE) || 31536000, includeSubDomains: false }
      : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com'],
        fontSrc: ["'self'", 'https://cdnjs.cloudflare.com'],
        // Map page (feature 18): OpenStreetMap tiles, and the icons of the Leaflet drawing toolbar.
        imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org', 'https://cdn.jsdelivr.net'],
        // The service worker fetches the CDN files itself to keep them for offline use; a worker's
        // fetch() is checked against connect-src whatever the file is (feature 14).
        connectSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com'],
        upgradeInsecureRequests: null,
      },
    },
  })
);
app.use(express.json({ limit: '100kb' })); // Limit request body to 100KB
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// Registered before the session middleware so it never touches the session store.
// Returns 503 when PostgreSQL cannot answer within HEALTH_TIMEOUT_MS.
const HEALTH_TIMEOUT_MS = 3000;
app.get('/api/health', async (req, res) => {
  let timer;
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('database health check timed out')), HEALTH_TIMEOUT_MS);
      }),
    ]);
    res.json({ status: 'healthy', database: 'up' });
  } catch (err) {
    console.error('Health check failed:', err.message);
    res.status(503).json({ status: 'unhealthy', database: 'down' });
  } finally {
    clearTimeout(timer);
  }
});

app.use(
  session({
    store: new pgSession({ pool, tableName: 'session', createTableIfMissing: true }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  })
);

// P1 from docs/security-audit.md: a blanket per-user cap on the authenticated API.
// Unauthenticated requests are skipped — the credential routes have their own per-IP and
// per-account limiters, /api/contact has its own per-IP limiter, and /api/health is
// registered above this point and never reaches it.
const apiSkip = process.env.RATE_LIMIT_DISABLED === 'true' ? () => true : () => false;
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => apiSkip() || !req.session.userId,
  keyGenerator: (req) => `user:${req.session.userId}`,
  message: { error: 'Too many requests. Please try again later.' },
});
app.use('/api/', apiLimiter);

// The page at / and /index.html depends on who is asking. The two handlers below read req.session,
// so they must stay after the session middleware above, and they must stay before express.static:
// static would otherwise answer these URLs with index.html for everyone and they would never run.
// A signed-in session (a demo one too) is passed on with next() and ends at static, which serves
// index.html. Vary: Cookie keeps caches from reusing one visitor's answer for another.
const isSignedIn = (req) => Boolean(req.session && req.session.userId);

// A fresh installation (no non-demo user yet; the same rule as setupRequired in /api/auth/status)
// has nothing to show at / except the setup form, so send the visitor there before any page loads.
async function redirectToSetup(req, res, next) {
  try {
    res.vary('Cookie');
    if (isSignedIn(req)) return next();
    const { rows } = await pool.query('SELECT EXISTS (SELECT 1 FROM users WHERE NOT is_demo) AS has_users');
    if (rows[0].has_users) return next();
    res.redirect(302, '/login.html');
  } catch (err) {
    next(err);
  }
}

// Once an account exists, visitors who are not signed in get the landing page.
function serveLanding(req, res, next) {
  if (isSignedIn(req)) return next();
  res.sendFile(path.join(__dirname, 'public', 'landing.html'));
}

app.get(['/', '/index.html'], redirectToSetup, serveLanding);

app.use(express.static(path.join(__dirname, 'public')));
app.use('/src', express.static(path.join(__dirname, 'src')));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/farms', require('./routes/farms'));
// Event records: the nested router goes before /api/cattle so it sees /api/cattle/:cattleId/<records> first.
const calvings = require('./routes/calvings');
app.use('/api/cattle/:cattleId/calvings', calvings.forCattle);
app.use('/api/calvings', calvings.router);
const treatments = require('./routes/treatments');
app.use('/api/cattle/:cattleId/treatments', treatments.forCattle);
app.use('/api/treatments', treatments.router);
const breedings = require('./routes/breedings');
const pregnancyChecks = require('./routes/pregnancy-checks');
app.use('/api/cattle/:cattleId/breedings', breedings.forCattle);
app.use('/api/breedings', breedings.router);
app.use('/api/cattle/:cattleId/pregnancy-checks', pregnancyChecks.forCattle);
app.use('/api/pregnancy-checks', pregnancyChecks.router);
const weighings = require('./routes/weighings');
app.use('/api/cattle/:cattleId/weighings', weighings.forCattle);
app.use('/api/weighings', weighings.router);
app.use('/api/cattle', require('./routes/cattle'));
app.use('/api/transactions', require('./routes/transactions'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/contact', require('./routes/contact'));

app.use((err, req, res, next) => {
  // Body the JSON parser could not read (malformed JSON, too large): a client error, not a server error
  if (err.type && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.status === 413 ? 'Request too large' : 'Invalid request body' });
  }
  // Thrown on purpose by a route (lib/records.js httpError), usually to roll back a transaction
  if (err.httpStatus) return res.status(err.httpStatus).json({ error: err.message });
  if (err.code === '23505') {
    const msg = err.constraint === 'users_email_key' ? 'That email is already registered' : 'Duplicate cow number';
    return res.status(409).json({ error: msg });
  }
  console.error(err);
  if (err.code === '23503') return res.status(401).json({ error: 'Session expired' });
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
