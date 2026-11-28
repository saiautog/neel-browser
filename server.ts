import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import express from 'express';
import type { Request, Response } from 'express';
import * as cheerio from 'cheerio';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname);

const PORT = Number(process.env.PORT) || 3000;
const MAX_REDIRECTS = 10;
const FETCH_TIMEOUT_MS = 10000;
const TOTAL_FETCH_BUDGET_MS = 14000;
const MAX_BODY_BYTES = 3 * 1024 * 1024; // 3 MB cap
const NEEL_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const NEEL_FETCH_HEADERS: Record<string, string> = {
  'User-Agent': NEEL_USER_AGENT,
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Sec-CH-UA': '"Chromium";v="131", "Not_A Brand";v="24"',
  'Sec-CH-UA-Mobile': '?0',
  'Sec-CH-UA-Platform': '"Windows"',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Upgrade-Insecure-Requests': '1',
  DNT: '1',
  'Sec-GPC': '1',
  Connection: 'close',
};

type TrackerCategory =
  | 'Analytics'
  | 'Advertising'
  | 'Social & Pixels'
  | 'Fingerprinting'
  | 'Third-Party Scripts'
  | 'Page Scripts';

interface TrackerRule {
  pattern: RegExp;
  category: TrackerCategory;
  reason: string;
  estimatedBytes: number;
}

const TRACKER_RULES: TrackerRule[] = [
  {
    pattern:
      /(^|\.)(google-analytics\.com|googletagmanager\.com|analytics\.google\.com|stats\.g\.doubleclick\.net)$/i,
    category: 'Analytics',
    reason: 'Google Analytics / Tag Manager telemetry',
    estimatedBytes: 54000,
  },
  {
    pattern:
      /(^|\.)(segment\.io|segment\.com|mixpanel\.com|amplitude\.com|heap\.io|heapanalytics\.com|plausible\.io)$/i,
    category: 'Analytics',
    reason: 'Behavioral event analytics SDK',
    estimatedBytes: 42000,
  },
  {
    pattern:
      /(^|\.)(hotjar\.com|clarity\.ms|fullstory\.com|mouseflow\.com|crazyegg\.com|logrocket\.com|smartlook\.com)$/i,
    category: 'Analytics',
    reason: 'Session replay and heatmap tracker',
    estimatedBytes: 68000,
  },
  {
    pattern:
      /(^|\.)(chartbeat\.com|chartbeat\.net|parsely\.com|quantserve\.com|scorecardresearch\.com|omtrdc\.net|demdex\.net|stats\.wp\.com|newrelic\.com|nr-data\.net|sentry\.io|datadoghq\.com|bugsnag\.com|matomo\..*)$/i,
    category: 'Analytics',
    reason: 'Audience measurement and telemetry beacon',
    estimatedBytes: 36000,
  },
  {
    pattern:
      /(^|\.)(doubleclick\.net|googleads\.g\.doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.com|pagead2\.googlesyndication\.com)$/i,
    category: 'Advertising',
    reason: 'Google ad network script or frame',
    estimatedBytes: 85000,
  },
  {
    pattern:
      /(^|\.)(adnxs\.com|adform\.net|adcolony\.com|applovin\.com|bidswitch\.net|bingads\.microsoft\.com|branch\.io|braze\.com|buysellads\.com|buysellads\.net|carbonads\.com|casalemedia\.com|chartboost\.com|clickadu\.com|criteo\.com|criteo\.net|doubleverify\.com|ethicalads\.io|exoclick\.com|flurry\.com|indexww\.com|inmobi\.com|ironsrc\.com|kissmetrics\.com|lijit\.com|media\.net|mediavine\.com|mgid\.com|mintegral\.com|moatads\.com|nativeads\.com|onetag-sys\.com|openx\.net|outbrain\.com|popads\.net|popcash\.net|propellerads\.com|pubmatic\.com|revcontent\.com|richaudience\.com|rtbhouse\.com|rubiconproject\.com|sharethrough\.com|smaato\.net|smartadserver\.com|sovrn\.com|spotxchange\.com|taboola\.com|tapjoy\.com|teads\.tv|triplelift\.com|unityads\.unity3d\.com|vungle\.com|yieldmo\.com|zemanta\.com|amazon-adsystem\.com|adsrvr\.org|adroll\.com|adsafeprotected\.com)$/i,
    category: 'Advertising',
    reason: 'Programmatic advertising and RTB tracker',
    estimatedBytes: 72000,
  },
  {
    pattern:
      /(^|\.)(connect\.facebook\.net|pixel\.facebook\.com|platform\.twitter\.com|ads-twitter\.com|snap\.licdn\.com|px\.ads\.linkedin\.com|ct\.pinterest\.com|analytics\.tiktok\.com|tr\.snapchat\.com|bat\.bing\.com|alb\.reddit\.com|pixel\.wp\.com)$/i,
    category: 'Social & Pixels',
    reason: 'Cross-site social tracking pixel or widget',
    estimatedBytes: 48000,
  },
  {
    pattern:
      /(^|\.)(fpjs\.io|fingerprint\.com|iovation\.com|threatmetrix\.com|perimeterx\.net|datadome\.co|bluecava\.com|tapad\.com|liveramp\.com|rlcdn\.com|id5-sync\.com|crwdcntrl\.net|agkn\.com|exelator\.com|krxd\.net)$/i,
    category: 'Fingerprinting',
    reason: 'Browser fingerprinting or identity graph broker',
    estimatedBytes: 44000,
  },
];

const COSMETIC_AD_SELECTORS = [
  '.adsbygoogle',
  'ins.adsbygoogle',
  '[id^="google_ads_"]',
  '[id^="div-gpt-ad"]',
  '[data-ad-slot]',
  '[data-ad-client]',
  '[data-ad-unit]',
  '[data-google-query-id]',
  '.ad-slot',
  '.ad-banner',
  '.ad-container',
  '.ad-wrapper',
  '.ad-box',
  '.ad-leaderboard',
  '.ad-sidebar',
  '.ad-placeholder',
  '.advertisement',
  '.sponsored-content',
  '.sponsored-post',
  '.sponsored-link',
  '.promoted-content',
  '.taboola-widget',
  '#taboola-below-article-thumbnails',
  '.OUTBRAIN',
  '.outbrain-widget',
  '[class*="outbrain"]',
  '[id*="taboola"]',
  'aside[aria-label*="advertisement" i]',
  '[aria-label="Advertisement"]',
  '[aria-label="Sponsored"]',
  'iframe[src*="doubleclick"]',
  'iframe[src*="googlesyndication"]',
  'iframe[src*="adnxs"]',
  'iframe[src*="amazon-adsystem"]',
  'ytd-ad-slot-renderer',
  'ytd-promoted-sparkles-web-renderer',
  'ytd-display-ad-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-banner-promo-renderer',
  'ytd-statement-banner-renderer',
  'ytd-action-companion-ad-renderer',
  '.ytp-ad-module',
  '.ytp-ad-overlay-container',
  '.ytp-ad-text-overlay',
  '#player-ads',
  '#masthead-ad',
];

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_reader',
  'utm_name',
  'fbclid',
  'gclid',
  'gbraid',
  'wbraid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'yclid',
  '_hsenc',
  '_hsmi',
  'mkt_tok',
  'vero_id',
  's_cid',
  'ref_src',
  'ref_url',
  'si',
  'oly_anon_id',
  'oly_enc_id',
  '_openstat',
  'rb_clickid',
]);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
]);

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase().trim();
  if (
    normalized === '::1' ||
    normalized === '::' ||
    normalized === '0:0:0:0:0:0:0:1' ||
    normalized === '0:0:0:0:0:0:0:0'
  ) {
    return true;
  }
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateIPv4(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0], 16);
      const lo = Number.parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateIPv4(ipv4);
      }
    }
    return true;
  }
  if (
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb') ||
    normalized.startsWith('ff') ||
    normalized.startsWith('64:ff9b:') ||
    normalized.startsWith('100::')
  ) {
    return true;
  }
  return false;
}

function isPrivateIp(address: string): boolean {
  if (net.isIPv4(address)) return isPrivateIPv4(address);
  if (net.isIPv6(address)) return isPrivateIPv6(address);
  return true;
}

function parsePublicUrlSyntax(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only public http:// and https:// addresses are allowed.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Missing hostname.');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local or private network addresses are blocked.');
  }

  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('Private IP addresses cannot be accessed through Neel Browser.');
  }

  return parsed;
}

interface ResolvedPublicEndpoint {
  url: URL;
  address: string;
  family: 4 | 6;
}

async function resolveSafePublicEndpoint(rawUrl: string): Promise<ResolvedPublicEndpoint> {
  const parsed = parsePublicUrlSyntax(rawUrl);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4 || ipVersion === 6) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private IP addresses cannot be accessed through Neel Browser.');
    }
    return { url: parsed, address: hostname, family: ipVersion };
  }

  let records: { address: string; family: number }[];
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve domain "${hostname}".`);
  }

  if (!records || records.length === 0) {
    throw new Error(`No public network address found for "${hostname}".`);
  }

  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error('Destination resolves to a restricted private network address.');
    }
  }

  // Prefer IPv4 when available for maximum compatibility, falling back to first validated record
  const preferred = records.find((r) => r.family === 4) ?? records[0];
  return {
    url: parsed,
    address: preferred.address,
    family: preferred.family === 6 ? 6 : 4,
  };
}

function stripTrackingQueryParams(
  urlObj: URL,
  source: 'request' | 'link',
  outList: { name: string; valuePreview: string; source: 'request' | 'link' }[],
): URL {
  const cleaned = new URL(urlObj.toString());
  const keys = Array.from(cleaned.searchParams.keys());
  for (const key of keys) {
    const lower = key.toLowerCase();
    if (TRACKING_QUERY_PARAMS.has(lower) || lower.startsWith('utm_')) {
      const val = cleaned.searchParams.get(key) || '';
      outList.push({
        name: key,
        valuePreview: val.length > 28 ? `${val.slice(0, 28)}...` : val,
        source,
      });
      cleaned.searchParams.delete(key);
    }
  }
  return cleaned;
}

function matchTrackerHost(hostname: string, fullUrl: string): TrackerRule | null {
  for (const rule of TRACKER_RULES) {
    if (rule.pattern.test(hostname)) {
      return rule;
    }
  }
  if (/\/(pixel|beacon|collect|analytics|track|telemetry|impression)(\.|\/|\?|$)/i.test(fullUrl)) {
    return {
      pattern: /.*/,
      category: 'Analytics',
      reason: 'Tracking beacon or analytics endpoint pattern',
      estimatedBytes: 18000,
    };
  }
  return null;
}

const SUPPORTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]);

function normalizeMimeType(contentType: string): string {
  return contentType.split(';')[0].trim().toLowerCase();
}

function isSupportedDocumentMime(mime: string): boolean {
  if (!mime) return true;
  if (
    mime === 'text/html' ||
    mime === 'application/xhtml+xml' ||
    mime === 'text/plain' ||
    mime === 'text/css' ||
    mime === 'text/csv' ||
    mime === 'text/markdown' ||
    mime === 'application/json' ||
    mime.endsWith('+json') ||
    mime === 'application/xml' ||
    mime === 'text/xml' ||
    mime === 'application/rss+xml' ||
    mime === 'application/atom+xml' ||
    mime.endsWith('+xml')
  ) {
    return true;
  }
  return SUPPORTED_IMAGE_MIMES.has(mime);
}

function detectCharset(contentType: string, buffer: Buffer): string {
  const ctMatch = contentType.match(/charset\s*=\s*["']?([a-zA-Z0-9._-]+)["']?/i);
  if (ctMatch?.[1]) {
    return ctMatch[1].trim().toLowerCase();
  }
  // Sniff first 4 KB as latin1 for <meta charset="..."> or <meta http-equiv="content-type" ...>
  const head = buffer.subarray(0, 4096).toString('latin1');
  const metaCharset = head.match(/<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9._-]+)/i);
  if (metaCharset?.[1]) {
    return metaCharset[1].trim().toLowerCase();
  }
  const xmlEncoding = head.match(/<\?xml[^>]+encoding\s*=\s*["']([a-zA-Z0-9._-]+)["']/i);
  if (xmlEncoding?.[1]) {
    return xmlEncoding[1].trim().toLowerCase();
  }
  return 'utf-8';
}

function decodeHtmlBuffer(buffer: Buffer, contentType: string): string {
  const charset = detectCharset(contentType, buffer);
  if (charset === 'utf-8' || charset === 'utf8' || charset === 'us-ascii' || charset === 'ascii') {
    return buffer.toString('utf8');
  }
  try {
    const decoder = new TextDecoder(charset, { fatal: false });
    return decoder.decode(buffer);
  } catch {
    // Fallback for uncommon charset aliases (e.g., latin1 / cp1252 / shift-jis)
    const aliasMap: Record<string, string> = {
      sjis: 'shift_jis',
      'shift-jis': 'shift_jis',
      'x-sjis': 'shift_jis',
      'ms932': 'shift_jis',
      'windows-31j': 'shift_jis',
      eucjp: 'euc-jp',
      latin1: 'windows-1252',
      'iso-8859-1': 'windows-1252',
      'iso8859-1': 'windows-1252',
      cp1252: 'windows-1252',
      gb2312: 'gbk',
    };
    const mapped = aliasMap[charset];
    if (mapped) {
      try {
        return new TextDecoder(mapped, { fatal: false }).decode(buffer);
      } catch {
        // Fall through to utf8
      }
    }
    return buffer.toString('utf8');
  }
}

function extractMetaRefreshUrl(html: string, base: URL): string | null {
  const headSlice = html.slice(0, 8192);
  const match = headSlice.match(
    /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["']([^"']+)["']/i,
  ) || headSlice.match(
    /<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]+http-equiv\s*=\s*["']?refresh["']?/i,
  );
  if (!match?.[1]) return null;
  const content = match[1];
  const delayMatch = content.match(/^\s*(\d+)/);
  const delaySec = delayMatch ? Number(delayMatch[1]) : 0;
  // Only auto-follow immediate/fast redirects (<= 2s)
  if (delaySec > 2) return null;
  const urlMatch = content.match(/url\s*=\s*['"]?([^'";\s]+)['"]?/i);
  if (!urlMatch?.[1]) return null;
  try {
    const target = new URL(urlMatch[1].trim(), base);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
    if (target.toString() === base.toString()) return null;
    return target.toString();
  } catch {
    return null;
  }
}

interface PinnedHttpResult {
  status: number;
  statusMessage: string;
  headers: http.IncomingHttpHeaders;
  buffer: Buffer;
}

function requestPinnedPublicUrl(
  endpoint: ResolvedPublicEndpoint,
  timeoutMs: number,
): Promise<PinnedHttpResult> {
  return new Promise((resolve, reject) => {
    const { url, address, family } = endpoint;
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;
    let settled = false;

    const finish = (err: Error | null, result?: PinnedHttpResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(result!);
    };

    const pinnedLookup = (
      _hostname: string,
      options: unknown,
      callback: (
        err: NodeJS.ErrnoException | null,
        addr: string | { address: string; family: number }[],
        fam?: number,
      ) => void,
    ) => {
      const wantsAll =
        typeof options === 'object' && options !== null && (options as { all?: boolean }).all === true;
      if (wantsAll) {
        callback(null, [{ address, family }]);
      } else {
        callback(null, address, family);
      }
    };

    const reqOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port ? Number(url.port) : isHttps ? 443 : 80,
      path: `${url.pathname || '/'}${url.search || ''}`,
      method: 'GET',
      headers: {
        ...NEEL_FETCH_HEADERS,
        Host: url.host,
      },
      agent: false,
      lookup: pinnedLookup as unknown as https.RequestOptions['lookup'],
      ...(isHttps ? { servername: net.isIP(url.hostname) ? undefined : url.hostname } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      const status = res.statusCode ?? 0;
      const statusMessage = res.statusMessage || '';
      const headers = res.headers;

      // Immediately close & discard body on redirects, error statuses, or unsupported media types
      if (status >= 300 && status < 400) {
        res.destroy();
        finish(null, { status, statusMessage, headers, buffer: Buffer.alloc(0) });
        return;
      }

      if (status < 200 || status >= 300) {
        res.destroy();
        finish(null, { status, statusMessage, headers, buffer: Buffer.alloc(0) });
        return;
      }

      const contentTypeHeader = Array.isArray(headers['content-type'])
        ? headers['content-type'][0]
        : headers['content-type'] || 'text/html';
      const mime = normalizeMimeType(contentTypeHeader);
      if (!isSupportedDocumentMime(mime)) {
        res.destroy();
        finish(
          new Error(
            `Unsupported media type (${mime || contentTypeHeader}). Neel renders web pages, feeds, JSON, text, and images.`,
          ),
        );
        return;
      }

      const encoding = (
        Array.isArray(headers['content-encoding'])
          ? headers['content-encoding'][0]
          : headers['content-encoding'] || ''
      )
        .trim()
        .toLowerCase();

      let stream: Readable = res;
      if (encoding === 'gzip' || encoding === 'x-gzip') {
        const gunzip = zlib.createGunzip();
        res.pipe(gunzip);
        stream = gunzip;
      } else if (encoding === 'deflate') {
        const inflate = zlib.createInflate();
        res.pipe(inflate);
        stream = inflate;
      } else if (encoding === 'br') {
        const brotli = zlib.createBrotliDecompress();
        res.pipe(brotli);
        stream = brotli;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      let wireBytes = 0;

      res.on('data', (rawChunk: Buffer) => {
        wireBytes += rawChunk.byteLength;
        if (wireBytes > MAX_BODY_BYTES * 2) {
          res.destroy();
          stream.destroy();
          finish(null, { status, statusMessage, headers, buffer: Buffer.concat(chunks) });
        }
      });

      stream.on('data', (chunk: Buffer | Uint8Array) => {
        if (settled) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.byteLength;
        if (totalBytes > MAX_BODY_BYTES) {
          const allowed = MAX_BODY_BYTES - (totalBytes - buf.byteLength);
          if (allowed > 0) {
            chunks.push(buf.subarray(0, allowed));
          }
          res.destroy();
          stream.destroy();
          finish(null, { status, statusMessage, headers, buffer: Buffer.concat(chunks) });
          return;
        }
        chunks.push(buf);
      });

      stream.on('end', () => {
        finish(null, { status, statusMessage, headers, buffer: Buffer.concat(chunks) });
      });

      stream.on('error', () => {
        res.destroy();
        if (chunks.length > 0) {
          finish(null, { status, statusMessage, headers, buffer: Buffer.concat(chunks) });
        } else {
          finish(new Error(`Connection interrupted while loading ${url.hostname}.`));
        }
      });

      res.on('error', () => {
        stream.destroy();
        if (chunks.length > 0) {
          finish(null, { status, statusMessage, headers, buffer: Buffer.concat(chunks) });
        } else {
          finish(new Error(`Connection interrupted while loading ${url.hostname}.`));
        }
      });
    });

    const timer = setTimeout(() => {
      req.destroy();
      finish(new Error('Connection timed out.'));
    }, timeoutMs);

    req.on('error', () => {
      finish(new Error(`Could not establish a connection to ${url.hostname}.`));
    });

    req.end();
  });
}

async function fetchPublicDocumentOnce(
  initialUrl: string,
  deadline: number,
): Promise<{
  finalUrl: string;
  html: string;
  rawBuffer?: Buffer;
  rawBytes: number;
  contentType: string;
  strippedCookieHeaders: number;
  durationMs: number;
}> {
  const startTime = Date.now();
  let currentUrl = initialUrl;
  let strippedCookieHeaders = 0;
  const visitedUrls = new Set<string>();
  let metaRefreshCount = 0;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remainingBudget = deadline - Date.now();
    if (remainingBudget <= 250) {
      throw new Error('Connection timed out while loading this page.');
    }

    const endpoint = await resolveSafePublicEndpoint(currentUrl);
    const validated = endpoint.url;
    const canonicalHop = validated.toString();
    if (visitedUrls.has(canonicalHop)) {
      throw new Error('This website redirected in a loop.');
    }
    visitedUrls.add(canonicalHop);

    const hopTimeoutMs = Math.min(FETCH_TIMEOUT_MS, remainingBudget);
    const res = await requestPinnedPublicUrl(endpoint, hopTimeoutMs);

    const setCookieHeader = res.headers['set-cookie'];
    if (Array.isArray(setCookieHeader)) {
      strippedCookieHeaders += setCookieHeader.length;
    }

    if (res.status >= 300 && res.status < 400) {
      const rawLoc = res.headers.location;
      const location = Array.isArray(rawLoc) ? rawLoc[0] : rawLoc;
      if (!location) {
        throw new Error('Redirect received without a destination URL.');
      }
      currentUrl = new URL(location, validated).toString();
      continue;
    }

    if (res.status < 200 || res.status >= 300) {
      throw new Error(
        `Remote site responded with HTTP ${res.status} (${res.statusMessage || 'Error'}).`,
      );
    }

    const rawCt = res.headers['content-type'];
    const contentType =
      (Array.isArray(rawCt) ? rawCt[0] : rawCt) || 'text/html';
    const mime = normalizeMimeType(contentType);

    if (SUPPORTED_IMAGE_MIMES.has(mime)) {
      return {
        finalUrl: canonicalHop,
        html: '',
        rawBuffer: res.buffer,
        rawBytes: res.buffer.byteLength,
        contentType,
        strippedCookieHeaders,
        durationMs: Date.now() - startTime,
      };
    }

    const decoded = decodeHtmlBuffer(res.buffer, contentType);

    // Follow immediate <meta http-equiv="refresh"> stub redirects (max 2)
    if (
      (mime === 'text/html' || mime === 'application/xhtml+xml' || !mime) &&
      metaRefreshCount < 2 &&
      decoded.length < 24000
    ) {
      const refreshTarget = extractMetaRefreshUrl(decoded, validated);
      if (refreshTarget && !visitedUrls.has(refreshTarget)) {
        metaRefreshCount += 1;
        currentUrl = refreshTarget;
        continue;
      }
    }

    return {
      finalUrl: canonicalHop,
      html: decoded,
      rawBytes: res.buffer.byteLength,
      contentType,
      strippedCookieHeaders,
      durationMs: Date.now() - startTime,
    };
  }

  throw new Error('Too many redirects while loading this page.');
}

async function fetchPublicDocument(initialUrl: string): Promise<{
  finalUrl: string;
  html: string;
  rawBuffer?: Buffer;
  rawBytes: number;
  contentType: string;
  strippedCookieHeaders: number;
  durationMs: number;
}> {
  const deadline = Date.now() + TOTAL_FETCH_BUDGET_MS;
  try {
    return await fetchPublicDocumentOnce(initialUrl, deadline);
  } catch (err) {
    // Smart apex -> www. fallback when an apex domain fails DNS/TLS/404/400
    const msg = err instanceof Error ? err.message : '';
    const isRetryableApexError =
      /Could not resolve domain|Could not establish a connection|HTTP 404|HTTP 400/i.test(msg);
    if (isRetryableApexError && deadline - Date.now() > 2500) {
      try {
        const parsed = new URL(initialUrl);
        const host = parsed.hostname.toLowerCase();
        const isApexCandidate =
          !net.isIP(host) &&
          !host.startsWith('www.') &&
          host.split('.').length <= 3;
        if (isApexCandidate) {
          const wwwUrl = new URL(parsed.toString());
          wwwUrl.hostname = `www.${host}`;
          return await fetchPublicDocumentOnce(wwwUrl.toString(), deadline);
        }
      } catch {
        // Return original error below
      }
    }
    throw err;
  }
}

function safeResolveUrl(raw: string | undefined, base: URL): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('#')) return trimmed || null;
  if (/^(javascript|vbscript|data):/i.test(trimmed)) return null;
  try {
    const resolved = new URL(trimmed, base);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

function isSafeImageSrc(raw: string | undefined, base: URL): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,/i.test(trimmed)) {
    return trimmed;
  }
  return safeResolveUrl(trimmed, base);
}

function resolveSrcsetAttr(rawSrcset: string, base: URL): string | null {
  const candidates = rawSrcset
    .split(/,(?=\s*[^\s,]+(?:\s+[^\s,]+)?\s*(?:,|$))/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const resolvedParts: string[] = [];
  for (const entry of candidates) {
    const spaceIdx = entry.search(/\s/);
    const rawUrl = spaceIdx === -1 ? entry : entry.slice(0, spaceIdx);
    const descriptor = spaceIdx === -1 ? '' : entry.slice(spaceIdx).trim();
    const resolved = isSafeImageSrc(rawUrl, base);
    if (resolved) {
      resolvedParts.push(descriptor ? `${resolved} ${descriptor}` : resolved);
    }
  }
  return resolvedParts.length > 0 ? resolvedParts.join(', ') : null;
}

function sanitizeCssUrls(css: string, base: URL): string {
  const stripped = css
    .replace(/expression\s*\(/gi, 'invalid(')
    .replace(/javascript\s*:/gi, '');
  return stripped.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi, (full, quote: string, raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return full;
    if (/^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,/i.test(trimmed)) {
      return `url("${trimmed}")`;
    }
    if (/^data:font\/|^data:application\/(font|x-font|octet-stream)/i.test(trimmed)) {
      return `url("${trimmed}")`;
    }
    if (/^(data|javascript|vbscript):/i.test(trimmed)) {
      return 'none';
    }
    const resolved = safeResolveUrl(trimmed, base);
    return resolved ? `url("${resolved}")` : 'none';
  });
}

type ReaderBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string }
  | { type: 'image'; src: string; alt: string };

const READER_IGNORE_ANCESTOR_SELECTOR =
  'script, style, nav, footer, header, aside, form, button, svg, iframe, noscript, template, .sidebar, .nav, .menu, .cookie, .banner, .advertisement, .ad, [role="navigation"], [role="banner"], [role="complementary"]';

function extractReaderArticle($: cheerio.CheerioAPI, baseUrl: URL, pageTitle: string) {
  const siteName =
    $('meta[property="og:site_name"]').attr('content')?.trim() ||
    baseUrl.hostname.replace(/^www\./, '');
  const byline =
    $('meta[name="author"]').attr('content')?.trim() ||
    $('[rel="author"], .author, .byline').first().text().trim().slice(0, 120) ||
    undefined;
  const excerpt =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    undefined;

  const candidates = [
    $('article').first(),
    $('main').first(),
    $('[role="main"]').first(),
    $('#mw-content-text').first(),
    $('.post-content, .article-content, .entry-content, .story-body').first(),
    $('body').first(),
  ];

  let root = candidates[candidates.length - 1];
  for (const cand of candidates) {
    if (cand.length > 0 && cand.text().trim().length > 260) {
      root = cand;
      break;
    }
  }

  const blocks: ReaderBlock[] = [];
  const seenText = new Set<string>();
  let totalWords = 0;

  const pushUniqueText = (text: string): string | null => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 2) return null;
    if (seenText.has(clean)) return null;
    seenText.add(clean);
    totalWords += clean.split(/\s+/).length;
    return clean;
  };

  root.find('h1, h2, h3, h4, p, blockquote, ul, ol, pre, img').each((_, el) => {
    if (blocks.length > 140) return;
    const tag = el.tagName?.toLowerCase();
    const $el = $(el);
    if ($el.closest(READER_IGNORE_ANCESTOR_SELECTOR).length > 0) return;

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const text = pushUniqueText($el.text());
      if (text && text !== pageTitle) {
        blocks.push({ type: 'heading', level: Number(tag[1]) as 1 | 2 | 3 | 4, text });
      }
    } else if (tag === 'p') {
      if ($el.closest('blockquote, li').length > 0) return;
      const text = pushUniqueText($el.text());
      if (text && text.length >= 24) {
        blocks.push({ type: 'paragraph', text });
      }
    } else if (tag === 'blockquote') {
      const text = pushUniqueText($el.text());
      if (text && text.length >= 12) {
        blocks.push({ type: 'blockquote', text });
      }
    } else if (tag === 'ul' || tag === 'ol') {
      if ($el.parents('ul, ol').length > 0) return;
      const items: string[] = [];
      $el.children('li').each((__, li) => {
        const text = $(li).text().replace(/\s+/g, ' ').trim();
        if (text.length >= 6 && items.length < 24) {
          items.push(text);
          totalWords += text.split(/\s+/).length;
        }
      });
      if (items.length > 0) {
        blocks.push({ type: 'list', ordered: tag === 'ol', items });
      }
    } else if (tag === 'pre') {
      const text = $el.text().trim();
      if (text.length >= 4) {
        blocks.push({ type: 'code', text: text.slice(0, 3000) });
      }
    } else if (tag === 'img') {
      const width = Number($el.attr('width') || 0);
      const height = Number($el.attr('height') || 0);
      if ((width > 0 && width < 90) || (height > 0 && height < 70)) return;
      const src = isSafeImageSrc($el.attr('src') || $el.attr('data-src'), baseUrl);
      const alt = ($el.attr('alt') || '').trim();
      if (src) {
        blocks.push({ type: 'image', src, alt });
      }
    }
  });

  const paragraphCount = blocks.filter((b) => b.type === 'paragraph').length;
  const isReadable = totalWords >= 110 && paragraphCount >= 2;

  return {
    title: pageTitle,
    byline,
    siteName,
    excerpt,
    wordCount: totalWords,
    readingTimeMinutes: Math.max(1, Math.round(totalWords / 220)),
    isReadable,
    blocks,
  };
}

function buildBridgeScript(nonce: string, token: string, baseHref: string): string {
  return `<script nonce="${nonce}">
(function () {
  var TOKEN = ${JSON.stringify(token)};
  var BASE = ${JSON.stringify(baseHref)};

  function postNav(url, newTab) {
    if (!url || !/^https?:\\/\\//i.test(url)) return;
    window.parent.postMessage({
      type: 'neel:navigate',
      token: TOKEN,
      url: url,
      newTab: Boolean(newTab)
    }, '*');
  }

  document.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el.tagName !== 'A') {
      el = el.parentElement;
    }
    if (!el) return;
    var href = el.getAttribute('href');
    if (!href || href.charAt(0) === '#') return;
    if (!/^https?:\\/\\//i.test(href)) return;
    e.preventDefault();
    postNav(href, e.metaKey || e.ctrlKey || e.shiftKey);
  }, true);

  var isMuted = false;

  function applyMuteState() {
    try {
      var media = document.querySelectorAll('audio, video');
      for (var i = 0; i < media.length; i++) {
        media[i].muted = isMuted;
      }
    } catch (_err) {
      // Ignore media access errors
    }
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.type !== 'neel:set-mute' || data.token !== TOKEN) return;
    isMuted = Boolean(data.muted);
    applyMuteState();
  });

  document.addEventListener('play', function (e) {
    if (!isMuted) return;
    var target = e.target;
    if (target && (target.tagName === 'AUDIO' || target.tagName === 'VIDEO')) {
      target.muted = true;
    }
  }, true);

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    e.preventDefault();
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    if (method !== 'get') return;
    var action = form.getAttribute('data-neel-action') || form.getAttribute('action') || BASE;
    try {
      var target = new URL(action, BASE);
      var fd = new FormData(form);
      fd.forEach(function (val, key) {
        if (typeof val === 'string') {
          target.searchParams.set(key, val);
        }
      });
      postNav(target.toString(), false);
    } catch (_err) {
      // Ignore malformed form actions
    }
  }, true);
})();
</script>`;
}

// ============================================================================
// YouTube Catalog & Watch Extraction (privacy-enhanced youtube-nocookie.com)
// ============================================================================
interface YouTubeCatalogItem {
  videoId: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
}

function isYouTubeHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'youtube.com' ||
    h === 'www.youtube.com' ||
    h === 'm.youtube.com' ||
    h === 'youtu.be' ||
    h === 'youtube-nocookie.com' ||
    h === 'www.youtube-nocookie.com'
  );
}

function extractYouTubeVideoId(urlObj: URL): string | null {
  const h = urlObj.hostname.toLowerCase();
  if (h === 'youtu.be') {
    const seg = urlObj.pathname.replace(/^\/+/, '').split('/')[0];
    return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
  }
  if (urlObj.pathname === '/watch') {
    const v = urlObj.searchParams.get('v') || '';
    return /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null;
  }
  const shortsMatch = urlObj.pathname.match(/^\/(shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
  if (shortsMatch) return shortsMatch[2];
  return null;
}

function extractTextFromYtNode(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const rec = node as { simpleText?: string; content?: string; runs?: { text?: string }[] };
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (typeof rec.content === 'string') return rec.content;
  if (Array.isArray(rec.runs)) {
    return rec.runs.map((r) => r.text || '').join('');
  }
  return '';
}

function extractLockupDuration(lockup: Record<string, unknown>): string | undefined {
  const contentImage = lockup.contentImage as Record<string, unknown> | undefined;
  const thumbVm = contentImage?.thumbnailViewModel as Record<string, unknown> | undefined;
  const overlays = thumbVm?.overlays;
  if (!Array.isArray(overlays)) return undefined;
  for (const overlay of overlays) {
    if (!overlay || typeof overlay !== 'object') continue;
    const bottom = (overlay as Record<string, unknown>).thumbnailBottomOverlayViewModel as
      | Record<string, unknown>
      | undefined;
    const badges = bottom?.badges;
    if (!Array.isArray(badges)) continue;
    for (const badge of badges) {
      if (!badge || typeof badge !== 'object') continue;
      const badgeVm = (badge as Record<string, unknown>).thumbnailBadgeViewModel as
        | { text?: string }
        | undefined;
      if (typeof badgeVm?.text === 'string' && badgeVm.text.trim()) {
        return badgeVm.text.trim();
      }
    }
  }
  return undefined;
}

function collectYouTubeVideosFromJson(root: unknown, out: YouTubeCatalogItem[], seen: Set<string>) {
  if (!root || typeof root !== 'object' || out.length >= 24) return;
  if (Array.isArray(root)) {
    for (const item of root) {
      collectYouTubeVideosFromJson(item, out, seen);
      if (out.length >= 24) break;
    }
    return;
  }

  const obj = root as Record<string, unknown>;

  // Classic YouTube video renderers (search results, feeds, grids)
  const candidate = (obj.videoRenderer || obj.compactVideoRenderer || obj.gridVideoRenderer) as
    | Record<string, unknown>
    | undefined;

  if (candidate && typeof candidate.videoId === 'string' && !seen.has(candidate.videoId)) {
    const vid = candidate.videoId;
    if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
      const title = extractTextFromYtNode(candidate.title).trim();
      const channel = (
        extractTextFromYtNode(candidate.ownerText) ||
        extractTextFromYtNode(candidate.longBylineText) ||
        extractTextFromYtNode(candidate.shortBylineText) ||
        'YouTube'
      ).trim();
      const duration = extractTextFromYtNode(candidate.lengthText).trim() || undefined;
      const views =
        extractTextFromYtNode(candidate.shortViewCountText).trim() ||
        extractTextFromYtNode(candidate.viewCountText).trim() ||
        undefined;

      if (title) {
        seen.add(vid);
        out.push({
          videoId: vid,
          title,
          channel,
          duration,
          views,
          thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        });
      }
    }
  }

  // Modern YouTube lockupViewModel (watch related sidebar & shelves)
  const lockup = obj.lockupViewModel as Record<string, unknown> | undefined;
  if (lockup && typeof lockup.contentId === 'string' && !seen.has(lockup.contentId)) {
    const vid = lockup.contentId;
    if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
      const metadata = lockup.metadata as Record<string, unknown> | undefined;
      const lockupMeta = metadata?.lockupMetadataViewModel as Record<string, unknown> | undefined;
      const title = extractTextFromYtNode(lockupMeta?.title).trim();
      const contentMeta = (lockupMeta?.metadata as Record<string, unknown> | undefined)
        ?.contentMetadataViewModel as { metadataRows?: { metadataParts?: { text?: unknown }[] }[] } | undefined;
      const rows = Array.isArray(contentMeta?.metadataRows) ? contentMeta.metadataRows : [];
      const channel =
        extractTextFromYtNode(rows[0]?.metadataParts?.[0]?.text).trim() || 'YouTube';
      const views =
        extractTextFromYtNode(rows[1]?.metadataParts?.[0]?.text).trim() || undefined;
      const duration = extractLockupDuration(lockup);

      if (title) {
        seen.add(vid);
        out.push({
          videoId: vid,
          title,
          channel,
          duration,
          views,
          thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        });
      }
    }
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      collectYouTubeVideosFromJson(val, out, seen);
      if (out.length >= 24) break;
    }
  }
}

function parseYouTubeInitialData(html: string): unknown | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const start = html.indexOf('{', idx + marker.length);
    if (start === -1) continue;

    let depth = 0;
    let inString = false;
    let escape = false;
    const limit = Math.min(html.length, start + 2_600_000);
    for (let i = start; i < limit; i++) {
      const ch = html[i];
      if (inString) {
        if (escape) {
          escape = false;
        } else if (ch === '\\') {
          escape = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === '{') {
          depth += 1;
        } else if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(html.slice(start, i + 1));
            } catch {
              return null;
            }
          }
        }
      }
    }
  }
  return null;
}

async function handleYouTubeBrowse(
  targetUrl: URL,
  upgradedFromHttp: boolean,
  shieldEnabled: boolean,
  strippedParams: { name: string; valuePreview: string; source: 'request' | 'link' }[],
) {
  const videoId = extractYouTubeVideoId(targetUrl);
  const query = targetUrl.searchParams.get('search_query') || undefined;

  // Normalize youtu.be / youtube-nocookie / mobile URLs to standard www.youtube.com for reliable metadata scraping
  const fetchTarget = videoId
    ? `https://www.youtube.com/watch?v=${videoId}`
    : query
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
      : targetUrl.toString().replace(/^https?:\/\/(m\.|www\.)?youtube(-nocookie)?\.com/i, 'https://www.youtube.com');

  let fetched: {
    html: string;
    finalUrl: string;
    contentType: string;
    rawBytes: number;
    strippedCookieHeaders: number;
    durationMs: number;
  } | null = null;

  try {
    fetched = await fetchPublicDocument(fetchTarget);
  } catch (err) {
    // If scraping fails on a direct watch link, still return the privacy embed player so video playback works
    if (!videoId) {
      throw err;
    }
  }

  const items: YouTubeCatalogItem[] = [];
  const seen = new Set<string>();
  if (videoId) seen.add(videoId);

  let rawTitle = query ? `YouTube Search: ${query}` : 'YouTube';
  let description: string | undefined;
  let channel: string | undefined;

  if (fetched) {
    const $ = cheerio.load(fetched.html);
    const ytData = parseYouTubeInitialData(fetched.html);
    if (ytData) {
      collectYouTubeVideosFromJson(ytData, items, seen);
    }

    rawTitle =
      $('meta[property="og:title"]').attr('content')?.trim() ||
      $('title').first().text().replace(/\s*-\s*YouTube$/i, '').trim() ||
      rawTitle;
    description = $('meta[property="og:description"]').attr('content')?.trim() || undefined;
    channel =
      $('link[itemprop="name"]').attr('content')?.trim() ||
      $('meta[name="author"]').attr('content')?.trim() ||
      undefined;
  }

  // Signed-out YouTube home returns an empty "Try searching" shell; load a live featured catalog automatically
  if (!videoId && items.length === 0) {
    try {
      const fallbackQuery = query || 'popular videos music science technology';
      const fallbackFetched = await fetchPublicDocument(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(fallbackQuery)}`,
      );
      const fallbackData = parseYouTubeInitialData(fallbackFetched.html);
      if (fallbackData) {
        collectYouTubeVideosFromJson(fallbackData, items, seen);
      }
      if (!fetched) {
        fetched = fallbackFetched;
      }
    } catch {
      // Keep graceful empty catalog if fallback fails
    }
  }

  const blockedItems = shieldEnabled
    ? [
        {
          id: 'yt-1',
          host: 'googleads.g.doubleclick.net',
          target: 'YouTube ad network and pre-roll telemetry',
          category: 'Advertising' as TrackerCategory,
          reason: 'Bypassed via youtube-nocookie.com privacy embed',
          estimatedBytes: 120000,
        },
        {
          id: 'yt-2',
          host: 'www.youtube.com',
          target: 'YouTube watch history & behavioral tracking cookies',
          category: 'Analytics' as TrackerCategory,
          reason: 'Stripped by Neel server-side catalog extraction',
          estimatedBytes: 64000,
        },
      ]
    : [];

  return {
    kind: 'youtube' as const,
    title: rawTitle,
    url: targetUrl.toString(),
    hostname: targetUrl.hostname,
    youtubeData: {
      kind: videoId ? ('watch' as const) : ('catalog' as const),
      query,
      videoId: videoId || undefined,
      title: rawTitle,
      channel,
      description,
      items,
    },
    shieldReport: {
      blockedItems,
      strippedParams,
      strippedCookieHeaders: fetched?.strippedCookieHeaders ?? 0,
      cosmeticRulesInjected: shieldEnabled ? COSMETIC_AD_SELECTORS.length : 0,
      rawHtmlBytes: fetched?.rawBytes ?? 0,
      cleanedHtmlBytes: Buffer.byteLength(JSON.stringify(items), 'utf8'),
      estimatedSavedBytes: (fetched?.rawBytes ?? 0) + (shieldEnabled ? 184000 : 0),
      fetchDurationMs: fetched?.durationMs ?? 0,
      httpsSecure: true,
      upgradedFromHttp,
      shieldPausedForSite: !shieldEnabled,
      finalUrl: targetUrl.toString(),
    },
  };
}

// ============================================================================
// Private Web Search (used for DuckDuckGo + Google Search graceful fallback)
// ============================================================================
function unwrapSearchResultUrl(rawHref: string): string | null {
  try {
    const normalized = rawHref.startsWith('//') ? `https:${rawHref}` : rawHref;
    const parsed = new URL(normalized, 'https://html.duckduckgo.com');
    const uddg = parsed.searchParams.get('uddg');
    const candidate = uddg ? decodeURIComponent(uddg) : parsed.toString();
    const target = new URL(candidate);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') return null;
    if (target.hostname.includes('duckduckgo.com')) return null;
    return stripTrackingQueryParams(target, 'link', []).toString();
  } catch {
    return null;
  }
}

async function runPrivateSearch(query: string, preferredLabel?: string) {
  const startTime = Date.now();
  const results: {
    title: string;
    url: string;
    displayUrl: string;
    snippet: string;
    source: 'web' | 'encyclopedia';
  }[] = [];
  let provider = preferredLabel || 'DuckDuckGo Private HTML';
  let instantSummary:
    | { title: string; description: string; url: string; extract: string }
    | undefined;

  const ddgPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
        {
          headers: {
            'User-Agent': NEEL_USER_AGENT,
            Accept: 'text/html',
            'Accept-Language': 'en-US,en;q=0.9',
            DNT: '1',
          },
          signal: controller.signal,
        },
      );
      if (!res.ok) return [];
      const html = await res.text();
      const $ = cheerio.load(html);
      const parsedItems: typeof results = [];

      $('.result').each((_, el) => {
        if (parsedItems.length >= 12) return;
        const $el = $(el);
        if ($el.hasClass('result--ad')) return;
        const $link = $el.find('a.result__a').first();
        const title = $link.text().replace(/\s+/g, ' ').trim();
        const rawHref = $link.attr('href') || '';
        const cleanUrl = unwrapSearchResultUrl(rawHref);
        const snippet = $el.find('.result__snippet').first().text().replace(/\s+/g, ' ').trim();
        if (title && cleanUrl) {
          let displayUrl = cleanUrl;
          try {
            const u = new URL(cleanUrl);
            displayUrl = `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
          } catch {
            // keep
          }
          parsedItems.push({
            title,
            url: cleanUrl,
            displayUrl: displayUrl.length > 68 ? `${displayUrl.slice(0, 68)}...` : displayUrl,
            snippet: snippet || 'Open cleanly through Neel Browser.',
            source: 'web',
          });
        }
      });
      return parsedItems;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  })();

  const wikiPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
          query,
        )}&format=json&srlimit=6&utf8=1`,
        {
          headers: {
            'User-Agent': 'NeelBrowser/1.0 (privacy-first reader)',
            Accept: 'application/json',
          },
          signal: controller.signal,
        },
      );
      if (!res.ok) return { items: [] as typeof results, summary: undefined };
      const data = (await res.json()) as {
        query?: {
          search?: { title: string; snippet: string }[];
        };
      };
      const items: typeof results = [];
      let summary: typeof instantSummary;

      const list = data.query?.search || [];
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        const plainSnippet = cheerio
          .load(`<div>${entry.snippet}</div>`)
          .text()
          .replace(/\s+/g, ' ')
          .trim();
        const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(
          entry.title.replace(/ /g, '_'),
        )}`;
        if (i === 0) {
          summary = {
            title: entry.title,
            description: 'Wikipedia Summary',
            url: pageUrl,
            extract: `${plainSnippet}...`,
          };
        }
        items.push({
          title: `${entry.title} — Wikipedia`,
          url: pageUrl,
          displayUrl: `en.wikipedia.org/wiki/${entry.title.replace(/ /g, '_')}`,
          snippet: plainSnippet,
          source: 'encyclopedia',
        });
      }
      return { items, summary };
    } catch {
      return { items: [] as typeof results, summary: undefined };
    } finally {
      clearTimeout(timer);
    }
  })();

  const [ddgResults, wikiData] = await Promise.all([ddgPromise, wikiPromise]);

  if (ddgResults.length > 0) {
    results.push(...ddgResults);
    instantSummary = wikiData.summary;
  } else if (wikiData.items.length > 0) {
    provider = 'Wikipedia OpenSearch (Private Fallback)';
    results.push(...wikiData.items);
    instantSummary = wikiData.summary;
  }

  return {
    query,
    provider,
    durationMs: Date.now() - startTime,
    results,
    instantSummary,
  };
}

function detectSearchEngineUrl(urlObj: URL): { query: string; label: string } | null {
  const host = urlObj.hostname.toLowerCase();
  const q = urlObj.searchParams.get('q')?.trim();
  const queryParam = urlObj.searchParams.get('query')?.trim();
  const p = urlObj.searchParams.get('p')?.trim();

  if ((host === 'google.com' || host === 'www.google.com') && q) {
    return { query: q, label: 'Private Search Fallback (Google Request Shielded)' };
  }
  if (
    (host === 'duckduckgo.com' || host === 'www.duckduckgo.com' || host === 'html.duckduckgo.com') &&
    q
  ) {
    return { query: q, label: 'DuckDuckGo Private Search' };
  }
  if (host === 'search.brave.com' && q) {
    return { query: q, label: 'Brave Search (Private Proxy)' };
  }
  if ((host === 'startpage.com' || host === 'www.startpage.com') && (queryParam || q)) {
    return { query: (queryParam || q)!, label: 'Startpage Private Search' };
  }
  if ((host === 'ecosia.org' || host === 'www.ecosia.org') && q) {
    return { query: q, label: 'Ecosia Search (Private Proxy)' };
  }
  if ((host === 'qwant.com' || host === 'www.qwant.com') && q) {
    return { query: q, label: 'Qwant Private Search' };
  }
  if ((host === 'kagi.com' || host === 'www.kagi.com') && q) {
    return { query: q, label: 'Kagi Search (Private Proxy)' };
  }
  if ((host === 'bing.com' || host === 'www.bing.com') && q) {
    return { query: q, label: 'Bing Search (Private Proxy)' };
  }
  if (host === 'search.yahoo.com' && p) {
    return { query: p, label: 'Yahoo Search (Private Proxy)' };
  }
  if ((host === 'perplexity.ai' || host === 'www.perplexity.ai') && q) {
    return { query: q, label: 'Perplexity Search (Private Proxy)' };
  }
  return null;
}

// ============================================================================
// HTML Sanitizer & Cosmetic Blocker
// ============================================================================
function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildNonHtmlDocument(
  mime: string,
  rawHtml: string,
  rawBuffer: Buffer | undefined,
  baseUrl: URL,
): string | null {
  if (SUPPORTED_IMAGE_MIMES.has(mime) && rawBuffer) {
    const safeMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
    const dataUri = `data:${safeMime};base64,${rawBuffer.toString('base64')}`;
    const filename = baseUrl.pathname.split('/').filter(Boolean).pop() || baseUrl.hostname;
    return `<!doctype html><html><head><title>${escapeHtmlText(filename)}</title><style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;box-sizing:border-box}img{max-width:100%;max-height:85vh;object-fit:contain;border-radius:6px;background:repeating-conic-gradient(#1e293b 0% 25%,#0f172a 0% 50%) 50%/16px 16px}.meta{margin-top:12px;font-size:12px;color:#94a3b8}</style></head><body><img src="${dataUri}" alt="${escapeHtmlText(filename)}" /><div class="meta">${escapeHtmlText(filename)} · ${escapeHtmlText(safeMime)} · ${(rawBuffer.byteLength / 1024).toFixed(1)} KB</div></body></html>`;
  }

  if (mime === 'application/json' || mime.endsWith('+json')) {
    let formatted = rawHtml;
    try {
      formatted = JSON.stringify(JSON.parse(rawHtml), null, 2);
    } catch {
      // Keep raw text if invalid JSON
    }
    return `<!doctype html><html><head><title>${escapeHtmlText(baseUrl.hostname)} — JSON</title><style>body{margin:0;padding:24px;background:#f8fafc;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.55}pre{margin:0;white-space:pre-wrap;word-break:break-word}</style></head><body><pre>${escapeHtmlText(formatted)}</pre></body></html>`;
  }

  if (
    mime === 'application/rss+xml' ||
    mime === 'application/atom+xml' ||
    mime === 'application/xml' ||
    mime === 'text/xml' ||
    mime.endsWith('+xml')
  ) {
    // Render RSS/Atom feeds as readable linked entries; fallback to formatted XML
    const $xml = cheerio.load(rawHtml, { xmlMode: true });
    const feedItems = $xml('item, entry');
    if (feedItems.length > 0) {
      const feedTitle =
        $xml('channel > title, feed > title').first().text().trim() || baseUrl.hostname;
      const listHtml: string[] = [];
      feedItems.slice(0, 60).each((_, item) => {
        const $item = $xml(item);
        const title = $item.find('title').first().text().trim() || 'Untitled entry';
        const link =
          $item.find('link').first().attr('href') ||
          $item.find('link').first().text().trim() ||
          '';
        const resolved = safeResolveUrl(link, baseUrl);
        const summary = $item
          .find('description, summary')
          .first()
          .text()
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 260);
        const pubDate = $item.find('pubDate, updated, published').first().text().trim();
        listHtml.push(
          `<article style="padding:14px 0;border-bottom:1px solid #e2e8f0"><h2 style="margin:0 0 4px;font-size:16px">${
            resolved
              ? `<a href="${escapeHtmlText(resolved)}" style="color:#1d4ed8;text-decoration:none">${escapeHtmlText(title)}</a>`
              : escapeHtmlText(title)
          }</h2>${pubDate ? `<div style="font-size:12px;color:#64748b;margin-bottom:6px">${escapeHtmlText(pubDate)}</div>` : ''}${
            summary ? `<p style="margin:0;font-size:14px;color:#334155">${escapeHtmlText(summary)}</p>` : ''
          }</article>`,
        );
      });
      return `<!doctype html><html><head><title>${escapeHtmlText(feedTitle)}</title><style>body{max-width:780px;margin:0 auto;padding:28px 24px 64px;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;background:#fff}h1{font-size:22px;margin:0 0 16px;padding-bottom:12px;border-bottom:2px solid #e2e8f0}</style></head><body><h1>${escapeHtmlText(feedTitle)}</h1>${listHtml.join('')}</body></html>`;
    }
    return `<!doctype html><html><head><title>${escapeHtmlText(baseUrl.hostname)} — XML</title><style>body{margin:0;padding:24px;background:#f8fafc;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.55}pre{margin:0;white-space:pre-wrap;word-break:break-word}</style></head><body><pre>${escapeHtmlText(rawHtml)}</pre></body></html>`;
  }

  if (
    mime === 'text/plain' ||
    mime === 'text/css' ||
    mime === 'text/csv' ||
    mime === 'text/markdown'
  ) {
    return `<!doctype html><html><head><title>${escapeHtmlText(baseUrl.hostname)}</title><style>body{margin:0;padding:24px;background:#ffffff;color:#0f172a;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.6}pre{margin:0;white-space:pre-wrap;word-break:break-word}</style></head><body><pre>${escapeHtmlText(rawHtml)}</pre></body></html>`;
  }

  return null;
}

function stripCommentNodes($: cheerio.CheerioAPI) {
  $('*')
    .contents()
    .each((_, node) => {
      if (node.type === 'comment') {
        $(node).remove();
      }
    });
  $.root()
    .contents()
    .each((_, node) => {
      if (node.type === 'comment') {
        $(node).remove();
      }
    });
}

function sanitizeAndInspectHtml(options: {
  rawHtml: string;
  rawBuffer?: Buffer;
  finalUrl: string;
  contentType: string;
  rawBytes: number;
  strippedCookieHeaders: number;
  durationMs: number;
  initialStrippedParams: { name: string; valuePreview: string; source: 'request' | 'link' }[];
  shieldEnabled: boolean;
  cosmeticBlocking: boolean;
  stripTrackingParams: boolean;
  lowBandwidth: boolean;
  upgradedFromHttp: boolean;
}) {
  const baseUrl = new URL(options.finalUrl);
  let lowBandwidthSavedBytes = 0;
  const blockedItems: {
    id: string;
    host: string;
    target: string;
    category: TrackerCategory;
    reason: string;
    estimatedBytes: number;
  }[] = [];
  const strippedParams = [...options.initialStrippedParams];
  let counter = 0;

  const addBlocked = (
    host: string,
    target: string,
    category: TrackerCategory,
    reason: string,
    estimatedBytes: number,
  ) => {
    counter += 1;
    blockedItems.push({
      id: `blk-${counter}`,
      host,
      target: target.length > 96 ? `${target.slice(0, 96)}...` : target,
      category,
      reason,
      estimatedBytes,
    });
  };

  const mime = normalizeMimeType(options.contentType);
  const nonHtmlDoc = buildNonHtmlDocument(mime, options.rawHtml, options.rawBuffer, baseUrl);
  const htmlSource = nonHtmlDoc ?? options.rawHtml;

  const $ = cheerio.load(htmlSource);

  // Strip HTML comments (prevents commented-out scripts/handlers & cuts payload bloat)
  stripCommentNodes($);

  // Unwrap safe <noscript> bodies into live DOM nodes so they go through full sanitization &
  // render fallback hero images/links on JS-heavy sites (e.g., apple.com, bbc.com)
  $('noscript').each((_, el) => {
    const $el = $(el);
    const inHead = $el.parents('head').length > 0;
    if (inHead) {
      $el.remove();
      return;
    }
    const rawInner = $el.html() || '';
    if (!rawInner.trim()) {
      $el.remove();
      return;
    }
    // Parse raw <noscript> text as real HTML nodes so downstream sanitizer cleans & resolves them
    $el.replaceWith(rawInner);
  });

  // Remove <template> elements completely (inert un-sanitized markup)
  $('template').remove();

  // Strip comments that may have been unwrapped from <noscript>
  stripCommentNodes($);

  const pageTitle =
    $('title').first().text().replace(/\s+/g, ' ').trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    baseUrl.hostname;

  const readerArticle = nonHtmlDoc
    ? {
        title: pageTitle,
        siteName: baseUrl.hostname.replace(/^www\./, ''),
        wordCount: 0,
        readingTimeMinutes: 1,
        isReadable: false,
        blocks: [] as ReaderBlock[],
      }
    : extractReaderArticle($, baseUrl, pageTitle);

  // Strip <script> tags and log trackers
  $('script').each((_, el) => {
    const $el = $(el);
    const src = $el.attr('src');
    const inlineText = $el.html() || '';

    if (src) {
      const resolved = safeResolveUrl(src, baseUrl);
      let host = baseUrl.hostname;
      try {
        if (resolved) host = new URL(resolved).hostname;
      } catch {
        // ignore
      }
      const matched = matchTrackerHost(host, resolved || src);
      if (matched && options.shieldEnabled) {
        addBlocked(host, resolved || src, matched.category, matched.reason, matched.estimatedBytes);
      } else if (options.shieldEnabled && host !== baseUrl.hostname && !host.endsWith(`.${baseUrl.hostname}`)) {
        addBlocked(
          host,
          resolved || src,
          'Third-Party Scripts',
          'Third-party script neutralized in web preview sandbox',
          28000,
        );
      }
    } else if (inlineText.trim().length > 0 && options.shieldEnabled) {
      const hasTrackerSignature =
        /(gtag\(|ga\(|fbq\(|_paq|mixpanel|amplitude|hotjar|clarity\(|dataLayer|adsbygoogle|doubleclick)/i.test(
          inlineText,
        );
      if (hasTrackerSignature) {
        addBlocked(
          baseUrl.hostname,
          'Inline analytics / ad initializer',
          'Analytics',
          'Inline tracking bootstrap removed',
          Math.max(Buffer.byteLength(inlineText, 'utf8'), 4096),
        );
      }
    }
    // Always remove scripts inside proxied web preview for strict XSS isolation
    $el.remove();
  });

  // Remove embedded iframes, objects, embeds, base
  $('iframe, object, embed, applet, base').each((_, el) => {
    const $el = $(el);
    const tag = el.tagName?.toLowerCase();
    const src = $el.attr('src') || $el.attr('data') || '';
    if (tag === 'iframe' && src && options.shieldEnabled) {
      const resolved = safeResolveUrl(src, baseUrl);
      let host = baseUrl.hostname;
      try {
        if (resolved) host = new URL(resolved).hostname;
      } catch {
        // ignore
      }
      const matched = matchTrackerHost(host, resolved || src);
      if (matched) {
        addBlocked(host, resolved || src, matched.category, matched.reason, matched.estimatedBytes);
      }
    }
    $el.remove();
  });

  $('meta[http-equiv]').each((_, el) => {
    const httpEquiv = ($(el).attr('http-equiv') || '').toLowerCase();
    if (httpEquiv === 'refresh' || httpEquiv === 'content-security-policy') {
      $(el).remove();
    }
  });

  // Links & stylesheets
  $('link').each((_, el) => {
    const $el = $(el);
    const rel = ($el.attr('rel') || '').toLowerCase();
    const href = $el.attr('href');
    const resolved = safeResolveUrl(href, baseUrl);

    if (resolved && options.shieldEnabled) {
      try {
        const host = new URL(resolved).hostname;
        const matched = matchTrackerHost(host, resolved);
        if (matched) {
          addBlocked(host, resolved, matched.category, `Preload/link to ${matched.reason}`, 8000);
          $el.remove();
          return;
        }
      } catch {
        // ignore
      }
    }

    if (rel.includes('stylesheet')) {
      if (options.lowBandwidth) {
        lowBandwidthSavedBytes += 18000;
        $el.remove();
      } else if (resolved) {
        $el.attr('href', resolved);
      } else {
        $el.remove();
      }
    } else if (
      rel.includes('prefetch') ||
      rel.includes('preconnect') ||
      rel.includes('pingback') ||
      rel.includes('modulepreload') ||
      (options.lowBandwidth && rel.includes('preload'))
    ) {
      $el.remove();
    } else if (resolved) {
      $el.attr('href', resolved);
    } else if (href) {
      $el.removeAttr('href');
    }
  });

  if (options.lowBandwidth) {
    $('style').remove();
    $('video, audio, source, picture, canvas, svg').each((_, el) => {
      lowBandwidthSavedBytes += 65000;
      $(el).remove();
    });
  } else {
    $('style').each((_, el) => {
      const css = $(el).html() || '';
      $(el).html(sanitizeCssUrls(css, baseUrl));
    });
  }

  // Resolve <source> srcset/src and <video>/<audio> poster/src
  $('source').each((_, el) => {
    const $el = $(el);
    const srcset = $el.attr('srcset');
    if (srcset) {
      const resolved = resolveSrcsetAttr(srcset, baseUrl);
      if (resolved) $el.attr('srcset', resolved);
      else $el.removeAttr('srcset');
    }
    const src = $el.attr('src');
    if (src) {
      const resolved = safeResolveUrl(src, baseUrl);
      if (resolved) $el.attr('src', resolved);
      else $el.removeAttr('src');
    }
  });

  $('video, audio').each((_, el) => {
    const $el = $(el);
    const poster = $el.attr('poster');
    if (poster) {
      const resolved = isSafeImageSrc(poster, baseUrl);
      if (resolved) $el.attr('poster', resolved);
      else $el.removeAttr('poster');
    }
    const src = $el.attr('src');
    if (src) {
      const resolved = safeResolveUrl(src, baseUrl);
      if (resolved) $el.attr('src', resolved);
      else $el.removeAttr('src');
    }
  });

  // Resolve SVG <use> / <image> and <input type="image"> relative URLs
  $('use, image, input[src]').each((_, el) => {
    const $el = $(el);
    for (const attr of ['href', 'xlink:href', 'src']) {
      const val = $el.attr(attr);
      if (!val || val.trim().startsWith('#')) continue;
      const resolved = isSafeImageSrc(val, baseUrl);
      if (resolved) $el.attr(attr, resolved);
      else $el.removeAttr(attr);
    }
  });

  // Images & 1x1 tracking pixels
  $('img').each((_, el) => {
    const $el = $(el);
    const rawPrimary = $el.attr('src') || '';
    const rawLazy =
      $el.attr('data-src') || $el.attr('data-original') || $el.attr('data-lazy-src') || '';
    const isTinyPlaceholder = /^data:image\/(gif|svg\+xml)/i.test(rawPrimary.trim());
    const rawSrc = (!rawPrimary || isTinyPlaceholder) && rawLazy ? rawLazy : rawPrimary || rawLazy;
    const width = Number($el.attr('width') || -1);
    const height = Number($el.attr('height') || -1);
    const resolved = isSafeImageSrc(rawSrc, baseUrl);

    let host = baseUrl.hostname;
    if (resolved && resolved.startsWith('http')) {
      try {
        host = new URL(resolved).hostname;
      } catch {
        // ignore
      }
    }

    const isPixel =
      (width >= 0 && width <= 1 && height >= 0 && height <= 1) ||
      (resolved ? Boolean(matchTrackerHost(host, resolved)) : false);

    if (isPixel && options.shieldEnabled) {
      const matched = resolved ? matchTrackerHost(host, resolved) : null;
      addBlocked(
        host,
        resolved || rawSrc || '1x1 tracking pixel',
        matched?.category || 'Social & Pixels',
        matched?.reason || 'Hidden 1×1 tracking pixel removed',
        4200,
      );
      $el.remove();
      return;
    }

    if (options.lowBandwidth) {
      lowBandwidthSavedBytes += 48000;
      const alt = ($el.attr('alt') || '').replace(/\s+/g, ' ').trim();
      if (alt.length >= 3 && alt.length <= 140) {
        $el.replaceWith(`<span class="neel-lb-alt">[Image: ${escapeHtmlText(alt)}]</span>`);
      } else {
        $el.remove();
      }
      return;
    }

    if (resolved) {
      $el.attr('src', resolved);
      $el.attr('referrerpolicy', 'no-referrer');
      $el.attr('loading', 'lazy');
      const srcset = $el.attr('srcset');
      if (srcset) {
        const resolvedSrcset = resolveSrcsetAttr(srcset, baseUrl);
        if (resolvedSrcset) $el.attr('srcset', resolvedSrcset);
        else $el.removeAttr('srcset');
      }
    } else {
      $el.remove();
    }
  });

  // Strip event handlers, ping, formaction, srcdoc, and unsafe URL schemes across all elements
  $('*').each((_, el) => {
    const $el = $(el);
    const attribs = (el as { attribs?: Record<string, string> }).attribs;
    if (!attribs) return;
    for (const attrName of Object.keys(attribs)) {
      const lower = attrName.toLowerCase();
      if (lower.startsWith('on') || lower === 'ping' || lower === 'formaction' || lower === 'srcdoc') {
        $el.removeAttr(attrName);
        continue;
      }
      if (lower === 'xlink:href' || lower === 'href' || lower === 'src' || lower === 'poster' || lower === 'background') {
        const val = (attribs[attrName] || '').trim();
        if (
          /^(javascript|vbscript):/i.test(val) ||
          /^data:(?!image\/(png|jpeg|jpg|gif|webp|avif);base64,)/i.test(val)
        ) {
          $el.removeAttr(attrName);
          continue;
        }
        // Resolve any lingering relative src/href/background attributes on custom elements
        if (val && !val.startsWith('#') && !/^https?:\/\//i.test(val) && !/^data:/i.test(val)) {
          const resolved = safeResolveUrl(val, baseUrl);
          if (resolved) {
            $el.attr(attrName, resolved);
          } else {
            $el.removeAttr(attrName);
          }
        }
      }
      if (lower === 'style') {
        const val = attribs[attrName] || '';
        if (/expression\s*\(|javascript\s*:/i.test(val)) {
          $el.removeAttr(attrName);
        } else if (/url\s*\(/i.test(val)) {
          $el.attr(attrName, sanitizeCssUrls(val, baseUrl));
        }
      }
    }
  });

  // Rewrite links and strip tracking parameters
  $('a, area').each((_, el) => {
    const $el = $(el);
    const rawHref = $el.attr('href');
    if (!rawHref || rawHref.trim().startsWith('#')) return;
    const resolved = safeResolveUrl(rawHref, baseUrl);
    if (!resolved) {
      $el.removeAttr('href');
      return;
    }

    let finalHref = resolved;
    if (options.shieldEnabled && options.stripTrackingParams) {
      try {
        finalHref = stripTrackingQueryParams(new URL(resolved), 'link', strippedParams).toString();
      } catch {
        // keep resolved
      }
    }

    $el.attr('href', finalHref);
    $el.attr('rel', 'noopener noreferrer');
    $el.removeAttr('target');
  });

  // Rewrite GET forms safely for postMessage submission bridge
  $('form').each((_, el) => {
    const $el = $(el);
    const method = ($el.attr('method') || 'get').toLowerCase();
    const rawAction = $el.attr('action') || options.finalUrl;
    const resolvedAction = safeResolveUrl(rawAction, baseUrl) || options.finalUrl;
    $el.removeAttr('action');
    if (method === 'get') {
      $el.attr('data-neel-action', resolvedAction);
    }
  });

  const nonce = crypto.randomBytes(16).toString('base64');
  const bridgeToken = crypto.randomBytes(16).toString('hex');

  const cspContent = [
    "default-src 'none';",
    options.lowBandwidth ? "img-src 'none';" : 'img-src https: http: data:;',
    options.lowBandwidth ? "style-src 'unsafe-inline';" : "style-src 'unsafe-inline' https: http:;",
    options.lowBandwidth ? "font-src 'none';" : 'font-src https: http: data:;',
    "media-src 'none';",
    "object-src 'none';",
    "frame-src 'none';",
    "connect-src 'none';",
    "form-action 'none';",
    `script-src 'nonce-${nonce}';`,
  ].join(' ');

  if ($('head').length === 0) {
    $('html').prepend('<head></head>');
  }

  $('head').prepend(
    `<meta charset="utf-8" /><meta name="referrer" content="no-referrer" /><meta http-equiv="Content-Security-Policy" content="${cspContent}" />`,
  );

  // Inject cosmetic ad-slot CSS hiding rules when shield + cosmetic blocking are active
  let cosmeticRulesInjected = 0;
  if (options.shieldEnabled && options.cosmeticBlocking) {
    cosmeticRulesInjected = COSMETIC_AD_SELECTORS.length;
    $('head').append(
      `<style data-neel-cosmetic="1">${COSMETIC_AD_SELECTORS.join(', ')} { display: none !important; visibility: hidden !important; height: 0 !important; overflow: hidden !important; }</style>`,
    );
  }

  if (options.lowBandwidth) {
    $('head').append(
      `<style data-neel-low-bandwidth="1">html, body { background: #ffffff !important; color: #0f172a !important; font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif !important; font-size: 16px; line-height: 1.65; margin: 0; padding: 0; } body { max-width: 780px; margin: 0 auto; padding: 28px 24px 64px; overflow-wrap: anywhere; } a { color: #3730a3; text-decoration: underline; text-underline-offset: 2px; } h1, h2, h3, h4 { line-height: 1.3; margin-top: 1.4em; color: #0f172a; } pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f1f5f9; padding: 2px 5px; border-radius: 4px; overflow-x: auto; } pre { padding: 12px; display: block; } blockquote { margin: 1em 0; padding-left: 14px; border-left: 2px solid #cbd5e1; color: #475569; } table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 14px; } th, td { border: 1px solid #e2e8f0; padding: 6px 10px; text-align: left; } .neel-lb-alt { display: inline-block; font-size: 12px; color: #64748b; font-style: italic; margin: 2px 4px; }</style>`,
    );
  } else {
    $('head').append(
      `<style>html { background-color: #ffffff; } body { overflow-wrap: anywhere; } img { max-width: 100%; height: auto; }</style>`,
    );
  }
  $('body').append(buildBridgeScript(nonce, bridgeToken, options.finalUrl));

  const sanitizedHtml = $.html();
  const cleanedHtmlBytes = Buffer.byteLength(sanitizedHtml, 'utf8');
  const blockedExternalBytes = blockedItems.reduce((sum, item) => sum + item.estimatedBytes, 0);
  const estimatedSavedBytes =
    Math.max(0, options.rawBytes - cleanedHtmlBytes) + blockedExternalBytes + lowBandwidthSavedBytes;

  return {
    kind: 'html' as const,
    title: pageTitle,
    url: options.finalUrl,
    hostname: baseUrl.hostname,
    sanitizedHtml,
    bridgeToken,
    readerArticle,
    shieldReport: {
      blockedItems,
      strippedParams: strippedParams.slice(0, 40),
      strippedCookieHeaders: options.strippedCookieHeaders,
      cosmeticRulesInjected,
      rawHtmlBytes: options.rawBytes,
      cleanedHtmlBytes,
      estimatedSavedBytes,
      fetchDurationMs: options.durationMs,
      httpsSecure: baseUrl.protocol === 'https:',
      upgradedFromHttp: options.upgradedFromHttp,
      shieldPausedForSite: !options.shieldEnabled,
      lowBandwidthMode: options.lowBandwidth,
      finalUrl: options.finalUrl,
    },
  };
}

// ============================================================================
// Express Server Setup
// ============================================================================
async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/browse', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Please provide a valid public http:// or https:// URL.' });
      return;
    }

    const shieldEnabled = req.query.shield !== '0';
    const cosmeticBlocking = req.query.cosmetic !== '0';
    const stripTrackingParams = req.query.stripParams !== '0';
    const httpsOnly = req.query.httpsOnly !== '0';
    const allowHttpFallback = req.query.allowHttpFallback === '1';
    const lowBandwidth = req.query.lowBandwidth === '1';

    try {
      const normalizedInput = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const originalParsed = parsePublicUrlSyntax(normalizedInput);

      const initialStrippedParams: {
        name: string;
        valuePreview: string;
        source: 'request' | 'link';
      }[] = [];

      const cleanedOriginal =
        shieldEnabled && stripTrackingParams
          ? stripTrackingQueryParams(originalParsed, 'request', initialStrippedParams)
          : originalParsed;

      // 1. Handle Google Search & DuckDuckGo Search gracefully with live organic fallback
      const searchMatch = detectSearchEngineUrl(cleanedOriginal);
      if (searchMatch) {
        const searchData = await runPrivateSearch(searchMatch.query, searchMatch.label);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          kind: 'search',
          title: `${searchMatch.query} — Search`,
          url: cleanedOriginal.toString(),
          hostname: cleanedOriginal.hostname,
          searchData,
          shieldReport: {
            blockedItems: shieldEnabled
              ? [
                  {
                    id: 'search-shield-1',
                    host: cleanedOriginal.hostname,
                    target: 'Search personalization cookies & ad trackers',
                    category: 'Analytics',
                    reason: 'Query routed through zero-cookie private search proxy',
                    estimatedBytes: 46000,
                  },
                ]
              : [],
            strippedParams: initialStrippedParams,
            strippedCookieHeaders: 0,
            cosmeticRulesInjected: 0,
            rawHtmlBytes: 0,
            cleanedHtmlBytes: Buffer.byteLength(JSON.stringify(searchData), 'utf8'),
            estimatedSavedBytes: shieldEnabled ? 46000 : 0,
            fetchDurationMs: searchData.durationMs,
            httpsSecure: true,
            upgradedFromHttp: originalParsed.protocol === 'http:' && httpsOnly,
            shieldPausedForSite: !shieldEnabled,
            finalUrl: cleanedOriginal.toString(),
          },
        });
        return;
      }

      // 2. HTTPS-Only automatic upgrade check
      let targetUrl = cleanedOriginal;
      let upgradedFromHttp = false;
      if (cleanedOriginal.protocol === 'http:' && httpsOnly && !allowHttpFallback) {
        const upgraded = new URL(cleanedOriginal.toString());
        upgraded.protocol = 'https:';
        targetUrl = upgraded;
        upgradedFromHttp = true;
      }

      // 3. Handle YouTube watch / search catalog extraction with youtube-nocookie.com
      if (isYouTubeHost(targetUrl.hostname)) {
        const ytPayload = await handleYouTubeBrowse(
          targetUrl,
          upgradedFromHttp,
          shieldEnabled,
          initialStrippedParams,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json(ytPayload);
        return;
      }

      // 4. Fetch public web document (catching HTTPS-Only upgrade failure gracefully)
      let fetched;
      try {
        fetched = await fetchPublicDocument(targetUrl.toString());
      } catch (fetchErr) {
        if (upgradedFromHttp) {
          res.status(426).json({
            httpsUpgradeFailed: true,
            originalHttpUrl: cleanedOriginal.toString(),
            attemptedHttpsUrl: targetUrl.toString(),
            error:
              fetchErr instanceof Error
                ? fetchErr.message
                : 'This site does not support a secure HTTPS connection.',
          });
          return;
        }
        throw fetchErr;
      }

      const payload = sanitizeAndInspectHtml({
        rawHtml: fetched.html,
        rawBuffer: fetched.rawBuffer,
        finalUrl: fetched.finalUrl,
        contentType: fetched.contentType,
        rawBytes: fetched.rawBytes,
        strippedCookieHeaders: fetched.strippedCookieHeaders,
        durationMs: fetched.durationMs,
        initialStrippedParams,
        shieldEnabled,
        cosmeticBlocking,
        stripTrackingParams,
        lowBandwidth,
        upgradedFromHttp,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load this address through Neel Browser.';
      res.status(422).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const HOST = process.env.HOST?.trim() || '127.0.0.1';
  app.listen(PORT, HOST, () => {
    console.log(`Neel Browser server listening on http://${HOST}:${PORT}`);
  });
}

process.on('uncaughtException', (err) => {
  console.error('Neel Browser caught non-fatal uncaughtException:', err?.message || err);
});

process.on('unhandledRejection', (reason) => {
  console.error(
    'Neel Browser caught non-fatal unhandledRejection:',
    reason instanceof Error ? reason.message : reason,
  );
});

startServer().catch((err) => {
  console.error('Failed to start Neel Browser server:', err);
  process.exit(1);
});
