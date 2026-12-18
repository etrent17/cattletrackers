// Unit tests for the express-validator chain used by POST /api/contact
// (lib/contact-validation.js). They run the rules against a plain request object,
// so no database, server, or mail transport is involved.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { validationResult } = require('express-validator');
const { contactValidation } = require('../../lib/contact-validation');

// Runs the same chain the route mounts and returns the validationResult for `data`.
async function runValidation(data) {
  const req = { body: data };
  for (const rule of contactValidation) {
    await rule.run(req);
  }
  return validationResult(req);
}

describe('Contact form validation', () => {
  it('accepts a valid submission with every field filled in', async () => {
    const result = await runValidation({
      name: 'John Doe',
      email: 'john@example.com',
      phone: '+1-555-123-4567',
      farmSize: 'medium',
      interests: ['calving', 'breeding'],
      message: 'Interested in demo',
      website: '',
    });
    assert.equal(result.isEmpty(), true);
  });

  it('accepts a submission with only the required fields', async () => {
    const result = await runValidation({
      name: 'John Doe',
      email: 'john@example.com',
      website: '',
    });
    assert.equal(result.isEmpty(), true);
  });

  it('rejects a missing name', async () => {
    const result = await runValidation({ email: 'test@test.com', website: '' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Name is required/);
  });

  it('rejects a name longer than 100 characters', async () => {
    const result = await runValidation({ name: 'x'.repeat(101), email: 'test@test.com', website: '' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Name is required/);
  });

  it('rejects an invalid email', async () => {
    const result = await runValidation({ name: 'Test', email: 'invalid', website: '' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Valid email/);
  });

  it('rejects an invalid phone format', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', phone: 'abc', website: '' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Invalid phone/);
  });

  it('rejects an invalid farm size', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', farmSize: 'huge', website: '' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Invalid farm size/);
  });

  it('rejects more than four interests', async () => {
    const result = await runValidation({
      name: 'Test',
      email: 'test@test.com',
      interests: ['a', 'b', 'c', 'd', 'e'],
      website: '',
    });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Maximum 4/);
  });

  it('rejects an interest outside the allowed list', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', interests: ['invalid'], website: '' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Invalid interest/);
  });

  it('rejects a message longer than 2000 characters', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', message: 'x'.repeat(2001), website: '' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Message max 2000/);
  });

  it('rejects a filled honeypot field', async () => {
    const result = await runValidation({ name: 'Test', email: 'test@test.com', website: 'spam' });
    assert.equal(result.isEmpty(), false);
    assert.match(result.array()[0].msg, /Spam detected/);
  });

  it('escapes HTML in the name and message before they reach the email', async () => {
    const req = { body: { name: '<script>alert(1)</script>', email: 'test@test.com', message: '<b>hi</b>' } };
    for (const rule of contactValidation) {
      await rule.run(req);
    }
    assert.equal(req.body.name, '&lt;script&gt;alert(1)&lt;&#x2F;script&gt;');
    assert.equal(req.body.message, '&lt;b&gt;hi&lt;&#x2F;b&gt;');
  });

  it('normalizes the email address', async () => {
    const req = { body: { name: 'Test', email: '  John.Doe@Example.COM ', website: '' } };
    for (const rule of contactValidation) {
      await rule.run(req);
    }
    assert.equal(req.body.email, 'john.doe@example.com');
  });
});
