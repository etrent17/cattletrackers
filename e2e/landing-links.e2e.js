// Verifies where the landing pages send their visitors (prompt 2.13): the marketing
// page under site/ must point at the app domain, and the app-served landing page at /
// must link to the app's own login. The contact form flow itself is covered by
// contact-form.e2e.js.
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
} = require('../test/helpers/contact');
const { stopServer, newContext, launchBrowser } = require('./helpers');

describe('landing page link targets', () => {
  let server;
  let baseUrl;
  let browser;
  let page;

  before(async () => {
    await prepareDatabase();
    await resetDatabase();
    // An account must exist, or the app redirects anonymous visitors to /login.html
    // (and the site page's auth-status check does the same).
    await createUser('landing@example.com', { role: 'admin' });

    // Serve the same site/ files that Caddy mounts in production, with the Express
    // API behind them, exactly like contact-form.e2e.js does.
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
  });

  beforeEach(async () => {
    await resetDatabase();
    await createUser('landing@example.com', { role: 'admin' });
  });

  after(async () => {
    await browser?.close();
    await stopServer(server);
    await pool.end();
  });

  test('the demo button links to the app domain', async () => {
    await page.goto(baseUrl + '/site/index.html');
    const href = await page.locator('#demo-btn').getAttribute('href');
    assert.match(href, /^https:\/\/app\.example\.com\/login\.html/);
  });

  test('the sign-in link points to the app domain', async () => {
    await page.goto(baseUrl + '/site/index.html');
    const signIn = page.locator('nav a', { hasText: 'Sign In' });
    const href = await signIn.getAttribute('href');
    assert.match(href, /^https:\/\/app\.example\.com\/login\.html$/);
  });

  test('the contact anchor in the navigation scrolls to the contact section', async () => {
    await page.goto(baseUrl + '/site/index.html');
    await page.locator('#contactForm').waitFor();
    await page.locator('nav a[href="#contact"]').first().click();

    // The section must end up inside the viewport (anchor navigation, possibly smooth).
    await page.waitForFunction(() => {
      const rect = document.getElementById('contact').getBoundingClientRect();
      return rect.top >= 0 && rect.top < window.innerHeight;
    });
  });

  test('the hero offers a call-to-action that leads to the contact section', async () => {
    await page.goto(baseUrl + '/site/index.html');
    const cta = page.locator('.hero-section a[href="#contact"]');
    assert.equal(await cta.count(), 1);
  });

  test('the app-served landing page links sign-in to the app itself', async () => {
    await page.goto(baseUrl + '/');
    const signIn = page.locator('nav a', { hasText: 'Sign In' });
    const href = await signIn.getAttribute('href');
    assert.equal(href, '/login.html');

    const demoBtn = await page.locator('#demo-btn').getAttribute('href');
    assert.equal(demoBtn, '/login.html');
  });
});
