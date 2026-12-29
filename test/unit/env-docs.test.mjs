// Guards the rule "a new process.env read must be documented in .env.example".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Test-only switches: they must never appear in a deployed .env, so they are exempt.
const TEST_ONLY = new Set(['TEST_DATABASE_URL', 'E2E_REAL_CDN']);

// Returns paths relative to the repo root, so they can be joined with root below.
const walk = (dir) =>
  readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    return statSync(join(root, rel)).isDirectory() ? walk(rel) : rel.endsWith('.js') ? [rel] : [];
  });

const sources = [
  'app.js', 'db.js', 'server.js', 'landing/server.js',
  ...walk('lib'), ...walk('routes'), ...walk('middleware'),
].map((p) => join(root, p));

test('every first-party process.env read is documented in .env.example', () => {
  // A commented-out entry (e.g. `# CONTACT_BRIDGE_TARGET=...`) still counts as documented:
  // optional overrides are shown with their default value but left commented so copying
  // .env.example to .env does not pin a value that should fall back to a computed default.
  const documented = new Set(
    readFileSync(join(root, '.env.example'), 'utf8')
      .split('\n')
      .map((line) => /^#?\s*([A-Z_][A-Z0-9_]*)=/.exec(line.trim())?.[1])
      .filter(Boolean)
  );

  const missing = new Map();
  for (const file of sources) {
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/process\.env\.([A-Z_][A-Z0-9_]*)/g)) {
      if (TEST_ONLY.has(name) || documented.has(name)) continue;
      if (!missing.has(name)) missing.set(name, []);
      missing.get(name).push(file.replace(`${root}/`, ''));
    }
  }

  assert.deepEqual(
    [...missing].map(([name, files]) => `${name} (${files.join(', ')})`),
    [],
    'add these to .env.example (or to TEST_ONLY if they are test-only)'
  );
});