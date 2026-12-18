#!/usr/bin/env bash
# Copies the marketing assets from site/ into landing/public/ and rewrites the
# hardcoded app URLs to the runtime placeholder (__APP_BASE_URL__), which
# server.js replaces with the validated APP_BASE_URL setting at request time.
#
# The landing image serves COPIES of these three files (not a mount) so the
# image context stays limited to landing files and the authenticated app UI
# (login.html, login.css, service-worker.js) is never included. Re-run this
# script after any change to the marketing site.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p landing/public
cp site/index.html site/landing.js site/styles.css landing/public/

sed -i 's#https://app\.example\.com/login\.html#__APP_BASE_URL__/login.html#g' landing/public/index.html

if ! grep -q '__APP_BASE_URL__/login\.html' landing/public/index.html; then
  echo "sync-assets: placeholder substitution failed - site/index.html no longer contains the expected app URLs" >&2
  exit 1
fi
if grep -q 'https://app\.example\.com' landing/public/index.html; then
  echo "sync-assets: hardcoded app URL still present in landing/public/index.html" >&2
  exit 1
fi

echo "landing/public synced from site/ (index.html, landing.js, styles.css)"