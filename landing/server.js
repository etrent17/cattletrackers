// Dedicated Express landing service (Prompt 4.1).
//
// Serves the marketing site (copies of the site/ assets, see sync-assets.sh),
// a container health endpoint, the canonical www -> landing redirect, and a
// fixed-destination bridge for POST /api/contact into the main app.
//
// This service deliberately has NO database, SMTP, or session access: the
// main app remains the owner of contact validation, email delivery,
// authentication, and the application APIs. It only ever forwards the exact
// POST /api/contact request to one configured URL; there is no wildcard
// proxy.
//
// Runtime configuration (all non-secret):
//   LANDING_DOMAIN        canonical landing hostname, e.g. example.com (required)
//   LANDING_WWW_DOMAIN    www hostname that redirects to the canonical one (required)
//   APP_BASE_URL          public origin of the app, e.g. https://app.example.com (required)
//   CONTACT_BRIDGE_TARGET fixed contact destination; defaults to APP_BASE_URL + /api/contact
//   BODY_LIMIT            max bridged request body size; defaults to 32kb
//   PORT                  listen port; defaults to 3000

const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');

const DEFAULT_PORT = 8080;
const DEFAULT_BODY_LIMIT = '32kb';
const DEFAULT_BRIDGE_TIMEOUT_MS = 30000;

// Hostname shape: one or more dot-separated labels of letters, digits and
// hyphens. A single label (e.g. "localhost") is allowed so local and CI
// setups can use it; the host allowlist below still only serves the
// configured domains.
const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;

function validateHostname(value, name) {
  if (typeof value !== 'string' || !HOSTNAME_RE.test(value)) {
    throw new Error(`${name} must be a valid hostname, got: ${JSON.stringify(value)}`);
  }
  return value.toLowerCase();
}

// The app CTA base URL is built from this validated, non-secret setting. It
// must be an absolute http(s) origin with no path, query, fragment, or
// credentials, so a malformed value can never produce a link to an
// attacker-chosen location.
function validateAppBaseUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('APP_BASE_URL must be a valid absolute URL, e.g. https://app.example.com');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('APP_BASE_URL must use http or https');
  }
  if (url.username || url.password) {
    throw new Error('APP_BASE_URL must not contain credentials');
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new Error('APP_BASE_URL must not contain a path, query, or fragment');
  }
  return url.origin;
}

// Strip an optional ":port" suffix; anything else that is not a bare hostname
// fails the allowlist comparison downstream.
function hostWithoutPort(rawHost) {
  if (typeof rawHost !== 'string') return '';
  return rawHost.replace(/:\d+$/, '').toLowerCase();
}

function createApp(config = {}) {
  const landingDomain = validateHostname(
    config.landingDomain ?? process.env.LANDING_DOMAIN,
    'LANDING_DOMAIN'
  );
  const wwwDomain = validateHostname(
    config.wwwDomain ?? process.env.LANDING_WWW_DOMAIN,
    'LANDING_WWW_DOMAIN'
  );
  const appBaseUrl = validateAppBaseUrl(config.appBaseUrl ?? process.env.APP_BASE_URL);
  const contactTarget =
    config.contactTarget ?? process.env.CONTACT_BRIDGE_TARGET ?? `${appBaseUrl}/api/contact`;
  const bodyLimit = config.bodyLimit ?? process.env.BODY_LIMIT ?? DEFAULT_BODY_LIMIT;
  const bridgeTimeoutMs = Number(config.bridgeTimeoutMs ?? process.env.BRIDGE_TIMEOUT_MS) || DEFAULT_BRIDGE_TIMEOUT_MS;
  const publicDir = config.publicDir ?? path.join(__dirname, 'public');

  const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');

  const app = express();
  app.disable('x-powered-by');

  // Security headers: the exact Prompt 2.11 landing policy that Caddy used to
  // set (Caddyfile), now applied by the landing service itself. Helmet's
  // extras are disabled so clients see exactly the five headers below, on
  // every response including the bridged /api/contact ones (Caddy used
  // header_down to achieve the same single copy).
  //
  // CSP notes: script-src has no 'unsafe-inline' (landing.js is an external
  // module); style-src keeps 'unsafe-inline' because index.html still carries
  // inline <style> blocks (documented in the Caddyfile until they move to
  // external CSS). HSTS is intentionally absent: TLS terminates at
  // the external edge, which sets HSTS (same reasoning as the Caddyfile).
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com'],
          fontSrc: ["'self'", 'https://cdnjs.cloudflare.com'],
          imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org', 'https://cdn.jsdelivr.net'],
          connectSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://cdnjs.cloudflare.com'],
          // The Caddyfile policy uses frame-ancestors 'none' (Helmet's default
          // is 'self', which would be weaker than the existing policy).
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
      originAgentCluster: false,
      dnsPrefetchControl: false,
      frameguard: { action: 'deny' },
      hidePoweredBy: true,
      hsts: false,
      noSniff: true,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    })
  );
  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
    next();
  });

  // Container health check (no database involved). Registered BEFORE the
  // host allowlist so container health checks that connect by IP (Host:
  // 127.0.0.1:...) keep working. It returns a fixed body and reveals no
  // host-dependent content, so bypassing the allowlist here is safe.
  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Host allowlist and canonical www redirect.
  //
  // The redirect target is built ONLY from the configured canonical landing
  // domain, never from the request Host header, so a forged Host (or
  // X-Forwarded-Host) cannot redirect visitors to an attacker-controlled
  // host. Path and query are preserved via req.originalUrl.
  app.use((req, res, next) => {
    const host = hostWithoutPort(req.headers.host);
    // Only redirect when the www host differs from the canonical host. If both
    // are configured to the same value (e.g. "localhost" in local/CI setups),
    // redirecting would loop forever.
    if (wwwDomain !== landingDomain && host === wwwDomain) {
      return res.redirect(301, `https://${landingDomain}${req.originalUrl}`);
    }
    if (host !== landingDomain) {
      return res.status(403).json({ success: false, error: 'Unknown host' });
    }
    next();
  });

  // Marketing page. The app CTA URLs are injected from the validated
  // APP_BASE_URL setting (placeholder written by sync-assets.sh); the
  // request Host header is never used to build links.
  app.get(['/', '/index.html'], (req, res) => {
    res.type('html').send(indexHtml.replaceAll('__APP_BASE_URL__', appBaseUrl));
  });

  // Remaining marketing assets (landing.js, styles.css). index:false so the
  // placeholder route above stays the only source of index.html. The
  // authenticated app UI (login.html, login.css, service-worker.js) is NOT
  // copied into this image and therefore 404s here.
  app.use(express.static(publicDir, { index: false }));

  // Contact bridge: the ONLY proxied route, fixed destination, POST only.
  //
  // Client-IP forwarding contract (see README.md): client-supplied
  // X-Forwarded-For / X-Real-IP / CF-Connecting-IP / Forwarded headers are
  // never trusted and are not forwarded. The bridge sets X-Forwarded-For to
  // the immediate peer address (the host-managed tunnel connector), matching
  // the current Caddy behavior (X-Forwarded-For {remote}). The app keeps
  // `trust proxy 1`. Changing the trust boundary (e.g. consuming
  // external edge client-IP metadata behind an allowlisted tunnel hop) is a separate change;
  // see landing/README.md ("Client-IP forwarding contract").
  //
  // The raw body is forwarded byte-for-byte so the app's own validation,
  // honeypot, and rate limiting see exactly what the browser sent. The
  // Origin header is preserved so the app's origin check keeps working.
  // Cookies, Authorization, and every other hop-specific or credential
  // header are dropped.
  app.post(
    '/api/contact',
    express.raw({ type: '*/*', limit: bodyLimit }),
    async (req, res) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), bridgeTimeoutMs);
      const headers = {
        'Content-Type': req.headers['content-type'] || 'application/json',
        'X-Forwarded-For': req.socket.remoteAddress || '',
        'X-Forwarded-Proto': 'http', // origin is HTTP behind the host-managed tunnel
        'X-Forwarded-Host': hostWithoutPort(req.headers.host),
      };
      if (req.headers.origin) headers['Origin'] = req.headers.origin;
      if (req.headers['user-agent']) headers['User-Agent'] = req.headers['user-agent'];
      if (req.headers.accept) headers['Accept'] = req.headers.accept;

      try {
        const upstream = await fetch(contactTarget, {
          method: 'POST',
          headers,
          body: req.body,
          signal: controller.signal,
          redirect: 'manual',
        });
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.status(upstream.status);
        const contentType = upstream.headers.get('content-type');
        if (contentType) res.set('Content-Type', contentType);
        res.send(buf);
      } catch (err) {
        if (controller.signal.aborted) {
          return res
            .status(504)
            .json({ success: false, error: 'Contact service timed out', code: 'BRIDGE_TIMEOUT' });
        }
        console.error('Contact bridge request failed:', err.message);
        res
          .status(502)
          .json({ success: false, error: 'Contact service unavailable', code: 'BRIDGE_ERROR' });
      } finally {
        clearTimeout(timer);
      }
    }
  );

  // Any other method on /api/contact is rejected; the path is never proxied.
  app.all('/api/contact', (req, res) => {
    res.set('Allow', 'POST').status(405).json({
      success: false,
      error: 'Method not allowed',
      code: 'METHOD_NOT_ALLOWED',
    });
  });

  // Everything else (including other /api/* paths such as the app's auth
  // routes) is not served and not proxied.
  app.use((req, res) => {
    res.status(404).json({ success: false, error: 'Not found' });
  });

  // Body-parser errors (oversized payloads) as JSON.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.status === 413 || err.type === 'entity.too.large') {
      return res
        .status(413)
        .json({ success: false, error: 'Request too large', code: 'PAYLOAD_TOO_LARGE' });
    }
    console.error(err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  });

  return app;
}

if (require.main === module) {
  let app;
  try {
    app = createApp();
  } catch (err) {
    console.error(`Landing service configuration error: ${err.message}`);
    process.exit(1);
  }
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  app.listen(port, () => {
    console.log(`Landing service listening on port ${port}`);
  });
}

module.exports = { createApp, validateHostname, validateAppBaseUrl, hostWithoutPort };