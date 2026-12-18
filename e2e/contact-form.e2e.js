// Exercises the production landing files under site/ and the browser-side contact
// form response handling. API outcomes are controlled so these tests are repeatable.
const { test, describe, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const {
  app,
  pool,
  prepareDatabase,
  resetDatabase,
  createUser,
  resetMailer,
} = require('../test/helpers/contact');
const { stopServer, newContext, launchBrowser } = require('./helpers');

describe('production landing contact form', () => {
  let server;
  let baseUrl;
  let browser;
  let page;
  let contactResponse;
  const submittedBodies = [];
  const pageErrors = [];

  before(async () => {
    await prepareDatabase();
    await resetDatabase();
    await createUser('landing@example.com', { role: 'admin' });

    // Serve the same site/ files that Caddy mounts in production, while keeping the
    // existing Express API available at /api for the page's auth-status request.
    const siteApp = express();
    siteApp.use('/site', express.static(path.join(__dirname, '..', 'site')));
    siteApp.use(app);
    server = await new Promise((resolve) => {
      const instance = siteApp.listen(0, '127.0.0.1', () => resolve(instance));
    });
    baseUrl = 'http://127.0.0.1:' + server.address().port;

    browser = await launchBrowser();
    page = await (await newContext(browser)).newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.route('**/api/contact', async (route) => {
      submittedBodies.push(route.request().postDataJSON());
      await route.fulfill({
        status: contactResponse.status,
        contentType: contactResponse.contentType || 'application/json',
        body: contactResponse.body,
      });
    });
  });

  beforeEach(async () => {
    await resetDatabase();
    await createUser('landing@example.com', { role: 'admin' });
    resetMailer();
    submittedBodies.length = 0;
    contactResponse = {
      status: 200,
      body: JSON.stringify({ success: true, message: 'Thanks, we will be in touch.' }),
    };
    await page.goto(baseUrl + '/site/index.html');
    await page.locator('#contactForm').waitFor();
  });

  after(async () => {
    await browser?.close();
    await stopServer(server);
    await pool.end();
  });

  const fillForm = async (email = 'owner@example.com') => {
    await page.fill('#contactForm [name="name"]', 'Ranch Owner');
    await page.fill('#contactForm [name="email"]', email);
    await page.fill('#contactForm [name="phone"]', '208-555-0100');
    await page.selectOption('#contactForm [name="farm-size"]', 'medium');
    await page.check('#contactForm [name="interest"][value="calving"]');
    await page.fill('#contactForm [name="message"]', 'Please contact me.');
  };

  const submit = () => page.locator('#contactForm button[type="submit"]').click();

  test('submits the entered details and confirms success only after the server succeeds', async () => {
    await fillForm();
    await submit();

    await page.locator('#contactForm .alert-success', { hasText: 'Thanks, we will be in touch.' }).waitFor();
    assert.equal(submittedBodies.length, 1);
    assert.equal(submittedBodies[0].name, 'Ranch Owner');
    assert.equal(submittedBodies[0].email, 'owner@example.com');
    assert.equal(submittedBodies[0].phone, '208-555-0100');
    assert.equal(submittedBodies[0].farmSize, 'medium');
    assert.deepEqual(submittedBodies[0].interests, ['calving']);
    assert.equal(submittedBodies[0].message, 'Please contact me.');
    assert.equal(await page.inputValue('#contactForm [name="name"]'), '');
    assert.equal(await page.locator('#contactForm button[type="submit"]').isDisabled(), false);
  });

  test('highlights and focuses a field named by the API validation response', async () => {
    contactResponse = {
      status: 400,
      body: JSON.stringify({
        success: false,
        error: 'Enter a valid email address.',
        code: 'VALIDATION_ERROR',
        field: 'email',
      }),
    };
    await fillForm();
    await submit();

    const email = page.locator('#contactForm [name="email"]');
    await email.waitFor();
    await page.locator('#contactForm .alert-danger', { hasText: 'Enter a valid email address.' }).waitFor();
    assert.match(await email.getAttribute('class'), /is-invalid/);
    assert.equal(await email.evaluate((element) => document.activeElement === element), true);
    assert.equal(await page.inputValue('#contactForm [name="name"]'), 'Ranch Owner');
  });

  test('shows the wait time returned with a rate-limit response', async () => {
    contactResponse = {
      status: 429,
      body: JSON.stringify({
        success: false,
        error: 'Too many contact requests.',
        code: 'RATE_LIMITED',
        retryAfter: 120,
      }),
    };
    await fillForm();
    await submit();

    await page.locator('#contactForm .alert-danger', { hasText: 'Too many requests. Please wait 2 minutes.' }).waitFor();
    assert.equal(await page.inputValue('#contactForm [name="email"]'), 'owner@example.com');
  });

  test('reports an invalid server response without clearing the form', async () => {
    contactResponse = { status: 200, contentType: 'text/plain', body: 'not JSON' };
    await fillForm();
    await submit();

    await page.locator('#contactForm .alert-danger', { hasText: 'Invalid server response' }).waitFor();
    assert.equal(await page.inputValue('#contactForm [name="name"]'), 'Ranch Owner');
  });

  test('reports a timeout and restores the submit button', async () => {
    await page.evaluate(() => {
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, options = {}) => {
        if (input === '/api/contact') {
          return new Promise((resolve, reject) => {
            if (options.signal.aborted) {
              reject(new DOMException('Aborted', 'AbortError'));
              return;
            }
            options.signal.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            }, { once: true });
          });
        }
        return realFetch(input, options);
      };

      const realSetTimeout = window.setTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) => (
        realSetTimeout(callback, delay === 10000 ? 0 : delay, ...args)
      );
    });
    await fillForm();
    await submit();

    await page.locator('#contactForm .alert-danger', { hasText: 'Request timed out. Please try again.' }).waitFor();
    assert.equal(await page.locator('#contactForm button[type="submit"]').isDisabled(), false);
  });

  test('shows a network error when the contact endpoint cannot be reached', async () => {
    await page.unroute('**/api/contact');
    await page.route('**/api/contact', (route) => route.abort());
    await fillForm();
    await submit();

    await page.locator('#contactForm .alert-danger', { hasText: 'Network error. Please check your connection and try again.' }).waitFor();
  });

  test('no uncaught JavaScript errors occurred', () => {
    assert.deepEqual(pageErrors, []);
  });
});
