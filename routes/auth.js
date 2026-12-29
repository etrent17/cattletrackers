const express = require('express');
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const { pool } = require('../db');
const { hashPassword, verifyPassword, dummyHash } = require('../lib/password');
const { createDemoUser } = require('../lib/demo');
const { requireAuth, validate } = require('../middleware/auth');
const { emailRule, loginPasswordRule, newPasswordRule, MAX_PASSWORD_LEN } = require('../lib/validation');

const router = express.Router();

// Demo session: 5 minutes (300 seconds) for quick trial
const DEMO_SESSION_MS = 5 * 60 * 1000;
const demoEnabled = () => process.env.DEMO_MODE === 'true';
const signupEnabled = () => process.env.ALLOW_OPEN_SIGNUP === 'true';

// Test-only switch, read once at startup
const skipLimit = process.env.RATE_LIMIT_DISABLED === 'true' ? () => true : () => false;

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, skip: skipLimit });
const demoLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipLimit,
  message: { error: 'Too many demo sessions from your network. Please try again later.' },
});

const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipLimit,
  keyGenerator: (req) => `user:${req.session.userId}`,
  message: { error: 'Too many password change attempts. Please try again later.' },
});

// Second factor on the credential endpoints: the per-IP limiter above is defeated by a
// botnet spread over many addresses, so also cap FAILED attempts per submitted account.
// Keyed on the normalized email (trim + lowercase, matching emailRule) so case/whitespace
// variants cannot mint fresh buckets. Only failures count (skipSuccessfulRequests): a
// legitimate user logging in repeatedly is never locked out, and the counter stays a
// credential-stuffing signal. Trade-off (accepted): an attacker can still exhaust
// *someone else's* bucket with failed attempts and briefly deny their logins; at 10/15 min
// this is the lesser evil versus unthrottled credential stuffing.
const accountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipLimit,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    // Runs before validation, so it must not assume email is a string: a truthy
    // non-string would throw inside .trim() and turn a malformed request into a 500.
    const email = req.body?.email;
    return `acct:${typeof email === 'string' ? email.trim().toLowerCase() : ''}`;
  },
  message: { error: 'Too many attempts for this account. Please try again later.' },
});

// The farms a user belongs to, with their role in each. A user with none is signed in but has no herd yet.
async function farmsFor(userId) {
  const { rows } = await pool.query(
    `SELECT f.id, f.name, m.role
     FROM farm_members m JOIN farms f ON f.id = m.farm_id
     WHERE m.user_id = $1
     ORDER BY m.created_at, f.id`,
    [userId]
  );
  return rows;
}

// farmId: pass a value (or null) to keep a known active farm; leave it undefined to use the user's first farm.
async function startSession(req, user, { isDemo = false, farmId } = {}) {
  let activeFarmId = farmId;
  if (activeFarmId === undefined) {
    const farms = isDemo ? [] : await farmsFor(user.id);
    activeFarmId = farms.length ? farms[0].id : null;
  }
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      Object.assign(req.session, { userId: user.id, email: user.email, role: user.role, isDemo, farmId: activeFarmId });
      if (isDemo) req.session.cookie.maxAge = DEMO_SESSION_MS;
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}

// Get demo status and check if current session is expired
router.get('/demo-status', async (req, res) => {
  if (!demoEnabled()) return res.status(404).json({ error: 'Demo mode is not enabled' });
  
  // Check for existing active demo session for this user IP/email
  const demoUser = await pool.query(
    "SELECT id, email, created_at FROM users WHERE is_demo AND email LIKE 'demo-%' ORDER BY created_at DESC LIMIT 1"
  );
  
  if (demoUser.rows.length === 0) {
    return res.json({ 
      demoEnabled: true,
      demoExpired: false,
      message: 'Demo is available. Start your 5-minute trial now!'
    });
  }
  
  const lastDemo = demoUser.rows[0];
  const fiveMinutesAgo = new Date(Date.now() - DEMO_SESSION_MS);
  
  // If user already has an active demo session, return it as valid
  if (lastDemo.created_at > fiveMinutesAgo) {
    await startSession(req, lastDemo, { isDemo: true });
    return res.json({ 
      demoEnabled: true,
      demoExpired: false,
      user: lastDemo,
      message: 'Demo session active. Enjoy your 5-minute trial!'
    });
  }
  
  // Demo expired - send expiration response to trigger contact form
  return res.status(200).json({ 
    demoEnabled: true,
    demoExpired: true,
    user: lastDemo,
    message: 'Your demo session has expired. Would you like to sign up for a full account or learn more?'
  });
});

router.get('/status', async (req, res) => {
  const setup = await pool.query('SELECT EXISTS (SELECT 1 FROM users WHERE NOT is_demo) AS has_users');
  let user = null;
  let farms = [];
  if (req.session.userId) {
    const { rows } = await pool.query('SELECT id, email, role, is_demo FROM users WHERE id = $1', [req.session.userId]);
    user = rows[0] || null;
    if (!user) req.session.destroy(() => {});
    else if (!user.is_demo) farms = await farmsFor(user.id);
  }
  const activeFarm = farms.find((f) => f.id === req.session.farmId);
  res.json({
    setupRequired: !setup.rows[0].has_users,
    demoEnabled: demoEnabled(),
    registrationEnabled: signupEnabled(),
    authenticated: Boolean(user),
    user: user && { id: user.id, email: user.email, role: user.role, isDemo: user.is_demo },
    farms,
    farmId: activeFarm ? activeFarm.id : null,
  });
});

router.post('/setup', limiter, accountLimiter, emailRule, newPasswordRule(), validate, async (req, res) => {
  const { email, password } = req.body;
  const hash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(727001)');
    const existing = await client.query('SELECT 1 FROM users WHERE NOT is_demo LIMIT 1');
    if (existing.rows.length) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Setup has already been completed' });
    }
    const { rows } = await client.query(
      "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'admin') RETURNING id, email, role",
      [email, hash]
    );
    await client.query('COMMIT');
    await startSession(req, rows[0]);
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.post('/register', limiter, accountLimiter, emailRule, newPasswordRule(), validate, async (req, res) => {
  if (!signupEnabled()) return res.status(403).json({ error: 'Sign-up is not open on this server' });
  const { email, password } = req.body;
  const hash = await hashPassword(password);
  let user;
  try {
    const { rows } = await pool.query(
      "INSERT INTO users (email, password_hash, role) VALUES ($1, $2, 'user') RETURNING id, email, role",
      [email, hash]
    );
    user = rows[0];
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'An account with that email already exists' });
    throw err;
  }
  await startSession(req, user);
  res.status(201).json({ user, farms: [] });
});

router.post('/login', limiter, accountLimiter, emailRule, loginPasswordRule, validate, async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await pool.query('SELECT id, email, role, password_hash FROM users WHERE email = $1', [email]);
  const user = rows[0];
  const ok = await verifyPassword(user ? user.password_hash : await dummyHash, password);
  if (!user || !ok) return res.status(401).json({ error: 'Invalid email or password' });
  await startSession(req, user);
  res.json({ user: { id: user.id, email: user.email, role: user.role } });
});

router.post('/demo', demoLimiter, async (req, res) => {
  if (!demoEnabled()) return res.status(404).json({ error: 'Demo mode is not enabled' });
  
  // Check for existing active demo session for this user IP
  const demoUser = await pool.query(
    "SELECT id, email, created_at FROM users WHERE is_demo AND email LIKE 'demo-%' ORDER BY created_at DESC LIMIT 1"
  );
  
  if (demoUser.rows.length > 0) {
    const lastDemo = demoUser.rows[0];
    const fiveMinutesAgo = new Date(Date.now() - DEMO_SESSION_MS);
    
    // If user already has an active demo session, return it
    if (lastDemo.created_at > fiveMinutesAgo) {
      await startSession(req, lastDemo, { isDemo: true });
      return res.json({ user: lastDemo });
    }
    
    // Demo expired - return the expired user so frontend can show contact form
    return res.status(200).json({ 
      demoExpired: true,
      message: 'Your demo session has expired. Would you like to sign up for a full account or learn more?',
      user: lastDemo
    });
  }
  
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM users WHERE is_demo');
  if (rows[0].n >= 200) {
    return res.status(503).json({ error: 'The demo is busy right now. Please try again in a few minutes.' });
  }
  
  const user = await createDemoUser();
  await startSession(req, user, { isDemo: true });
  res.status(201).json({ user });
});

const CURRENT_PASSWORD_MSG = 'Enter your current password';
const NEW_PASSWORD_MSG = 'New password must be 10 to 128 characters';

// Changes the signed-in user's password. The current password is checked with argon2.
// On success every other session of the user is deleted (other browsers and devices are
// signed out) and the current session is regenerated with a new ID, so a session ID that
// leaked before the change is no longer valid.
router.post('/password',
  requireAuth,
  passwordLimiter,
  body('currentPassword').isString().withMessage(CURRENT_PASSWORD_MSG).bail().isLength({ min: 1, max: MAX_PASSWORD_LEN }).withMessage(CURRENT_PASSWORD_MSG),
  newPasswordRule('newPassword', NEW_PASSWORD_MSG),
  validate,
  async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const { rows } = await pool.query(
      'SELECT id, email, role, password_hash, is_demo FROM users WHERE id = $1',
      [req.session.userId]
    );
    const user = rows[0];
    if (!user) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: 'Session expired' });
    }
    if (user.is_demo) return res.status(403).json({ error: "Demo accounts can't change their password" });
    if (!(await verifyPassword(user.password_hash, currentPassword))) {
      // 400, not 401: the browser treats 401 as "signed out" and would leave the page.
      return res.status(400).json({ error: 'Current password is incorrect' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: 'New password must be different from the current one' });
    }

    const hash = await hashPassword(newPassword);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);
      await client.query("DELETE FROM session WHERE sid <> $1 AND sess->>'userId' = $2", [req.sessionID, String(user.id)]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    await startSession(req, user, { farmId: req.session.farmId == null ? null : req.session.farmId });
    res.json({ ok: true });
  }
);

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true });
  });
});

module.exports = router;