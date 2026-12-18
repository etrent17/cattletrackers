// Validation and JSON body-limit coverage for the contact endpoint.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { request, app, useDatabase } = require('../helpers/contact');

useDatabase();

const validSubmission = {
  name: 'Ranch Owner',
  email: 'owner@example.com',
};

const invalidCases = [
  ['name', { name: '' }],
  ['email', { email: 'not-an-email' }],
  ['phone', { phone: 'not a phone' }],
  ['farmSize', { farmSize: 'huge' }],
  ['interests', { interests: ['calving', 'breeding', 'health', 'reports', 'unknown'] }],
  ['interests[0]', { interests: ['unknown'] }],
  ['message', { message: 'x'.repeat(2001) }],
];

test('rejects invalid contact fields with a field-specific validation response', async () => {
  for (const [field, values] of invalidCases) {
    const response = await request(app)
      .post('/api/contact')
      .send({ ...validSubmission, ...values })
      .expect(400);

    assert.equal(response.body.success, false, field);
    assert.equal(response.body.code, 'VALIDATION_ERROR', field);
    assert.equal(response.body.field, field, field);
  }
});

test('returns 400 for malformed JSON', async () => {
  const response = await request(app)
    .post('/api/contact')
    .set('Content-Type', 'application/json')
    .send('{"name":')
    .expect(400);

  assert.equal(response.body.error, 'Invalid request body');
});

test('returns 413 for a JSON body larger than the configured limit', async () => {
  const response = await request(app)
    .post('/api/contact')
    .send({ ...validSubmission, message: 'x'.repeat(102400) })
    .expect(413);

  assert.equal(response.body.error, 'Request too large');
});
