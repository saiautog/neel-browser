import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatBytes,
  getHostnameLabel,
  getInternalTitle,
  INTERNAL_ROUTES,
  isInternalUrl,
  resolveAddressInput,
  upgradeHttpUrlToHttps,
} from '../src/utils/browserHelpers';

test('resolveAddressInput normalizes internal routes, domains, and unsafe schemes', () => {
  assert.equal(resolveAddressInput('   ', 'duckduckgo'), INTERNAL_ROUTES.NEWTAB);
  assert.equal(resolveAddressInput('NEEL://SETTINGS', 'duckduckgo'), INTERNAL_ROUTES.SETTINGS);
  assert.equal(resolveAddressInput('neel://unknown', 'duckduckgo'), INTERNAL_ROUTES.NEWTAB);

  assert.equal(resolveAddressInput('example.com/docs', 'duckduckgo'), 'https://example.com/docs');
  assert.equal(
    resolveAddressInput('http://example.com:80/', 'duckduckgo'),
    'http://example.com:80/',
  );
  assert.equal(resolveAddressInput('127.0.0.1:3000', 'duckduckgo'), 'https://127.0.0.1:3000');

  // Unsafe schemes must fall back to search rather than being treated as direct URLs
  const jsResolved = resolveAddressInput('javascript:alert(1)', 'duckduckgo');
  assert.ok(jsResolved.startsWith('https://duckduckgo.com/?q='));

  const fileResolved = resolveAddressInput('file:///C:/Windows/win.ini', 'brave');
  assert.ok(fileResolved.startsWith('https://search.brave.com/search?q='));
});

test('upgradeHttpUrlToHttps upgrades http and clears port 80 while keeping custom ports', () => {
  assert.equal(upgradeHttpUrlToHttps('http://example.com/path'), 'https://example.com/path');
  assert.equal(upgradeHttpUrlToHttps('http://example.com:80/path'), 'https://example.com/path');
  assert.equal(
    upgradeHttpUrlToHttps('http://example.com:8080/path'),
    'https://example.com:8080/path',
  );
  assert.equal(upgradeHttpUrlToHttps('https://example.com/'), 'https://example.com/');
});

test('internal route helpers and formatting utilities behave consistently', () => {
  assert.equal(isInternalUrl('neel://downloads'), true);
  assert.equal(isInternalUrl('https://example.com'), false);
  assert.equal(getInternalTitle('neel://bookmarks'), 'Bookmarks');
  assert.equal(getHostnameLabel('https://www.wikipedia.org/wiki/Rust'), 'wikipedia.org');
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1536), '1.5 KB');
});
