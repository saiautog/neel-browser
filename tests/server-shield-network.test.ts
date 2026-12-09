import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPrivateIp,
  isPrivateIPv4,
  isPrivateIPv6,
  parsePublicUrlSyntax,
  safeDownloadFilename,
} from '../server/network.ts';
import { sanitizeAndInspectHtml } from '../server/sanitizer.ts';
import { detectSearchEngineUrl } from '../server/search.ts';
import {
  COSMETIC_AD_SELECTORS,
  matchTrackerHost,
  stripTrackingQueryParams,
} from '../server/shield.ts';

test('isPrivateIPv4 blocks loopback, RFC1918, CGNAT, link-local, and multicast', () => {
  for (const ip of [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.168.1.1',
    '224.0.0.1',
    '999.1.1.1',
  ]) {
    assert.equal(isPrivateIPv4(ip), true, `Expected private IPv4: ${ip}`);
  }

  for (const ip of ['1.1.1.1', '8.8.8.8', '93.184.216.34', '172.32.0.1']) {
    assert.equal(isPrivateIPv4(ip), false, `Expected public IPv4: ${ip}`);
  }
});

test('isPrivateIPv6 blocks loopback, ULA, link-local, and IPv4-mapped private addresses', () => {
  for (const ip of [
    '::1',
    '::',
    'fc00::1',
    'fd12:3456:789a::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:169.254.169.254',
  ]) {
    assert.equal(isPrivateIPv6(ip), true, `Expected private IPv6: ${ip}`);
  }

  assert.equal(isPrivateIp('2606:4700:4700::1111'), false);
  assert.equal(isPrivateIp('::ffff:1.1.1.1'), false);
});

test('parsePublicUrlSyntax rejects local hostnames, private IPs, and unsafe schemes', () => {
  assert.throws(() => parsePublicUrlSyntax('file:///C:/Windows/win.ini'));
  assert.throws(() => parsePublicUrlSyntax('javascript:alert(1)'));
  assert.throws(() => parsePublicUrlSyntax('http://localhost:3000/'));
  assert.throws(() => parsePublicUrlSyntax('http://sub.localhost/'));
  assert.throws(() => parsePublicUrlSyntax('http://printer.local/'));
  assert.throws(() => parsePublicUrlSyntax('http://metadata.google.internal/'));
  assert.throws(() => parsePublicUrlSyntax('http://127.0.0.1:9/'));
  assert.throws(() => parsePublicUrlSyntax('http://169.254.169.254/latest/meta-data/'));

  const ok = parsePublicUrlSyntax('https://example.com/articles?id=42');
  assert.equal(ok.hostname, 'example.com');
});

test('stripTrackingQueryParams removes trackers and preserves functional parameters', () => {
  const strippedList: { name: string; valuePreview: string; source: 'request' | 'link' }[] = [];
  const cleaned = stripTrackingQueryParams(
    new URL('https://example.com/post?utm_source=feed&fbclid=abc&_openstat=xyz&page=2&q=neel'),
    'request',
    strippedList,
  );

  assert.equal(cleaned.toString(), 'https://example.com/post?page=2&q=neel');
  assert.deepEqual(
    strippedList.map((item) => item.name),
    ['utm_source', 'fbclid', '_openstat'],
  );
});

test('matchTrackerHost identifies trackers from unified shield rules', () => {
  assert.equal(matchTrackerHost('www.google-analytics.com', '')?.category, 'Analytics');
  assert.equal(matchTrackerHost('matomo.myorg.org', '')?.category, 'Analytics');
  assert.equal(matchTrackerHost('cdn.carbonads.com', '')?.category, 'Advertising');
  assert.equal(matchTrackerHost('example.com', 'https://example.com/about'), null);
});

test('matchTrackerHost covers the merged Peter Lowe blocklist by suffix', () => {
  // 2mdn.net is a Google ad server from the bulk list, not the curated groups.
  assert.equal(matchTrackerHost('2mdn.net', '')?.category, 'Advertising');
  assert.equal(matchTrackerHost('ads.2mdn.net', '')?.category, 'Advertising');
  assert.equal(matchTrackerHost('not2mdn.net', ''), null);
});

test('sanitizeAndInspectHtml strips scripts, handlers, pixels, and injects cosmetic CSS and bridge', () => {
  const rawHtml = `
    <!doctype html>
    <html>
      <head><title>Test Page</title></head>
      <body onload="alert(1)">
        <script src="https://www.googletagmanager.com/gtm.js"></script>
        <iframe src="https://doubleclick.net/ad"></iframe>
        <img src="https://pixel.facebook.com/tr" width="1" height="1" />
        <a href="https://example.org/story?utm_medium=social&id=9" ping="https://tracker.test">Read</a>
        <p onclick="evil()">First paragraph with enough content for testing sanitization.</p>
      </body>
    </html>
  `;

  const result = sanitizeAndInspectHtml({
    rawHtml,
    finalUrl: 'https://example.com/',
    contentType: 'text/html',
    rawBytes: Buffer.byteLength(rawHtml, 'utf8'),
    strippedCookieHeaders: 1,
    durationMs: 12,
    initialStrippedParams: [],
    shieldEnabled: true,
    cosmeticBlocking: true,
    stripTrackingParams: true,
    lowBandwidth: false,
    upgradedFromHttp: false,
  });

  assert.equal(result.kind, 'html');
  assert.equal(result.title, 'Test Page');
  assert.ok(!result.sanitizedHtml.includes('googletagmanager.com'));
  assert.ok(!result.sanitizedHtml.includes('onload='));
  assert.ok(!result.sanitizedHtml.includes('onclick='));
  assert.ok(!result.sanitizedHtml.includes('ping='));
  assert.ok(result.sanitizedHtml.includes('https://example.org/story?id=9'));
  assert.ok(result.sanitizedHtml.includes('data-neel-cosmetic="1"'));
  assert.ok(result.sanitizedHtml.includes(result.bridgeToken));
  assert.equal(result.shieldReport.cosmeticRulesInjected, COSMETIC_AD_SELECTORS.length);
  assert.ok(result.shieldReport.blockedItems.length >= 3);
  assert.equal(result.shieldReport.strippedParams[0]?.name, 'utm_medium');
});

test('sanitizeAndInspectHtml in low-bandwidth mode removes icon/manifest links that CSP would block', () => {
  const rawHtml = `
    <!doctype html>
    <html>
      <head>
        <title>LB Page</title>
        <link rel="icon" href="/favicon.ico" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="stylesheet" href="/site.css" />
        <link rel="canonical" href="https://example.com/lb" />
      </head>
      <body><img src="https://example.com/pic.png" alt="A descriptive alt text" /><p>Body text.</p></body>
    </html>
  `;

  const result = sanitizeAndInspectHtml({
    rawHtml,
    finalUrl: 'https://example.com/lb',
    contentType: 'text/html',
    rawBytes: Buffer.byteLength(rawHtml, 'utf8'),
    strippedCookieHeaders: 0,
    durationMs: 5,
    initialStrippedParams: [],
    shieldEnabled: true,
    cosmeticBlocking: true,
    stripTrackingParams: true,
    lowBandwidth: true,
    upgradedFromHttp: false,
  });

  assert.equal(result.kind, 'html');
  assert.ok(result.sanitizedHtml.includes("img-src 'none'"));
  assert.ok(!result.sanitizedHtml.includes('rel="icon"'));
  assert.ok(!result.sanitizedHtml.includes('apple-touch-icon'));
  assert.ok(!result.sanitizedHtml.includes('rel="manifest"'));
  assert.ok(!result.sanitizedHtml.includes('site.css'));
  assert.ok(!result.sanitizedHtml.includes('<img'));
  assert.ok(result.sanitizedHtml.includes('[Image: A descriptive alt text]'));
  // canonical has no fetch side effect and may stay, but must not break CSP
  assert.ok(result.sanitizedHtml.includes('rel="canonical"'));
});

test('sanitizeAndInspectHtml removes media elements and CSP-blocked preloads in normal mode', () => {
  const rawHtml = `
    <!doctype html>
    <html>
      <head>
        <title>Media Page</title>
        <link rel="preload" as="script" href="https://cdn.example.com/app.js" />
        <link rel="preload" as="font" href="https://cdn.example.com/font.woff2" />
        <link rel="preload" as="fetch" href="https://api.example.com/data" />
      </head>
      <body>
        <video poster="https://example.com/poster.jpg"><source src="https://cdn.example.com/v.webm" type="video/webm" /></video>
        <audio src="https://cdn.example.com/a.mp3"></audio>
        <img src="https://example.com/pic.png" alt="pic" />
        <p>Text with enough content for the sanitizer to keep.</p>
      </body>
    </html>
  `;

  const result = sanitizeAndInspectHtml({
    rawHtml,
    finalUrl: 'https://example.com/media',
    contentType: 'text/html',
    rawBytes: Buffer.byteLength(rawHtml, 'utf8'),
    strippedCookieHeaders: 0,
    durationMs: 5,
    initialStrippedParams: [],
    shieldEnabled: true,
    cosmeticBlocking: true,
    stripTrackingParams: true,
    lowBandwidth: false,
    upgradedFromHttp: false,
  });

  assert.equal(result.kind, 'html');
  assert.ok(!result.sanitizedHtml.includes('<video'));
  assert.ok(!result.sanitizedHtml.includes('<audio'));
  assert.ok(!result.sanitizedHtml.includes('<source'));
  assert.ok(!result.sanitizedHtml.includes('as="script"'));
  assert.ok(!result.sanitizedHtml.includes('as="fetch"'));
  assert.ok(result.sanitizedHtml.includes('as="font"'));
  assert.ok(result.sanitizedHtml.includes('<img'));
  assert.ok(result.shieldReport.blockedItems.some((b) => b.category === 'Media'));
  assert.ok(result.shieldReport.blockedItems.some((b) => b.reason === 'Preload blocked by CSP'));
});

test('safeDownloadFilename removes traversal and unsafe Windows characters', () => {
  assert.equal(safeDownloadFilename('../../secret/report:2026?.pdf'), 'report_2026_.pdf');
  assert.equal(safeDownloadFilename('   '), 'download');
});

test('detectSearchEngineUrl reports the original engine for rerouted searches', () => {
  const google = detectSearchEngineUrl(new URL('https://www.google.com/search?q=neel+browser'));
  assert.equal(google?.engine, 'Google');
  assert.equal(google?.query, 'neel browser');

  const bing = detectSearchEngineUrl(new URL('https://www.bing.com/search?q=privacy'));
  assert.equal(bing?.engine, 'Bing');

  const ddg = detectSearchEngineUrl(new URL('https://html.duckduckgo.com/html/?q=private+search'));
  assert.equal(ddg?.engine, '');

  assert.equal(detectSearchEngineUrl(new URL('https://example.com/?q=nope')), null);
});
