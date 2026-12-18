// Contact endpoint contract and email delivery behavior. Email is captured by
// test/helpers/contact.js and never leaves the test process.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  request,
  app,
  useDatabase,
  sentMessages,
  setMailError,
  resetMailer,
} = require('../helpers/contact');

useDatabase();
beforeEach(resetMailer);

const submission = {
  name: 'A & B Ranch',
  email: 'owner@example.com',
  phone: '208-555-0100',
  farmSize: 'medium',
  interests: ['calving', 'reports'],
  message: 'Please send more information.',
  website: '',
};

test('accepts a contact submission and sends the email to the configured recipient', async () => {
  const response = await request(app).post('/api/contact').send(submission).expect(200);

  assert.equal(response.body.success, true);
  assert.match(response.body.message, /Thank you/);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].to, 'sales@example.test');
  assert.equal(sentMessages[0].from, 'Cattle Trackers <noreply@example.test>');
  assert.equal(sentMessages[0].replyTo, 'owner@example.com');
  assert.match(sentMessages[0].html, /A &amp; B Ranch/);
  assert.match(sentMessages[0].html, /Calving Management, Financial Reports/);
  assert.doesNotMatch(sentMessages[0].html, /A & B Ranch/);
});

test('allows same-origin requests and the configured landing domains', async () => {
  await request(app).post('/api/contact').send(submission).expect(200);
  await request(app)
    .post('/api/contact')
    .set('Origin', 'https://www.example.test')
    .send(submission)
    .expect(200);

  assert.equal(sentMessages.length, 2);
});

test('allows landing-domain origins over http and non-default ports (local validation)', async () => {
  // Prompt 3.1: the local stack serves the landing site as
  // http://<LANDING_DOMAIN>:8080, so the origin check must not require
  // https or a default port.
  await request(app)
    .post('/api/contact')
    .set('Origin', 'http://example.test:8080')
    .send(submission)
    .expect(200);

  assert.equal(sentMessages.length, 1);
});

test('rejects an untrusted Origin without sending email', async () => {
  const response = await request(app)
    .post('/api/contact')
    .set('Origin', 'https://attacker.example')
    .send(submission)
    .expect(403);

  assert.equal(response.body.code, 'INVALID_ORIGIN');
  assert.equal(sentMessages.length, 0);
});

test('rejects a filled honeypot without sending email', async () => {
  const response = await request(app)
    .post('/api/contact')
    .send({ ...submission, website: 'spam text' })
    .expect(400);

  assert.equal(response.body.code, 'SPAM_DETECTED');
  assert.equal(sentMessages.length, 0);
});

test('returns a server error when SMTP delivery fails', async () => {
  setMailError(new Error('SMTP is unavailable'));

  const response = await request(app).post('/api/contact').send(submission).expect(500);

  assert.equal(response.body.success, false);
  assert.equal(response.body.code, 'SERVER_ERROR');
  assert.equal(sentMessages.length, 1);
});
