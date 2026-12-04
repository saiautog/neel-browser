import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';
import {
  FETCH_TIMEOUT_MS,
  MAX_BODY_BYTES,
  MAX_DOWNLOAD_BYTES,
  MAX_REDIRECTS,
  NEEL_FETCH_HEADERS,
  SUPPORTED_IMAGE_MIMES,
  TOTAL_FETCH_BUDGET_MS,
} from './config.ts';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  '0.0.0.0',
]);

export function isPrivateIPv4(ip: string): boolean {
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

export function isPrivateIPv6(ip: string): boolean {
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

export function isPrivateIp(address: string): boolean {
  if (net.isIPv4(address)) return isPrivateIPv4(address);
  if (net.isIPv6(address)) return isPrivateIPv6(address);
  return true;
}

export function parsePublicUrlSyntax(rawUrl: string): URL {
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

export interface ResolvedPublicEndpoint {
  url: URL;
  address: string;
  family: 4 | 6;
}

export async function resolveSafePublicEndpoint(rawUrl: string): Promise<ResolvedPublicEndpoint> {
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

export function normalizeMimeType(contentType: string): string {
  return contentType.split(';')[0].trim().toLowerCase();
}

export function isSupportedDocumentMime(mime: string): boolean {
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
    const aliasMap: Record<string, string> = {
      sjis: 'shift_jis',
      'shift-jis': 'shift_jis',
      'x-sjis': 'shift_jis',
      ms932: 'shift_jis',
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
  const match =
    headSlice.match(
      /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["']([^"']+)["']/i,
    ) ||
    headSlice.match(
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
  allowAnyMime = false,
  maxBytes = MAX_BODY_BYTES,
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
        typeof options === 'object' &&
        options !== null &&
        (options as { all?: boolean }).all === true;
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
      if (!allowAnyMime && !isSupportedDocumentMime(mime)) {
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
        if (wireBytes > maxBytes * 2) {
          res.destroy();
          stream.destroy();
          finish(null, { status, statusMessage, headers, buffer: Buffer.concat(chunks) });
        }
      });

      stream.on('data', (chunk: Buffer | Uint8Array) => {
        if (settled) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.byteLength;
        if (totalBytes > maxBytes) {
          const allowed = maxBytes - (totalBytes - buf.byteLength);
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

export interface PublicDocumentResult {
  finalUrl: string;
  html: string;
  rawBuffer?: Buffer;
  rawBytes: number;
  contentType: string;
  strippedCookieHeaders: number;
  durationMs: number;
}

async function fetchPublicDocumentOnce(
  initialUrl: string,
  deadline: number,
): Promise<PublicDocumentResult> {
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
    const contentType = (Array.isArray(rawCt) ? rawCt[0] : rawCt) || 'text/html';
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

export async function fetchPublicDocument(initialUrl: string): Promise<PublicDocumentResult> {
  const deadline = Date.now() + TOTAL_FETCH_BUDGET_MS;
  try {
    return await fetchPublicDocumentOnce(initialUrl, deadline);
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isRetryableApexError =
      /Could not resolve domain|Could not establish a connection|HTTP 404|HTTP 400/i.test(msg);
    if (isRetryableApexError && deadline - Date.now() > 2500) {
      try {
        const parsed = new URL(initialUrl);
        const host = parsed.hostname.toLowerCase();
        const isApexCandidate =
          !net.isIP(host) && !host.startsWith('www.') && host.split('.').length <= 3;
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

export interface PublicDownloadResult {
  finalUrl: string;
  buffer: Buffer;
  contentType: string;
  contentDisposition: string | null;
  rawBytes: number;
}

export async function fetchPublicDownload(initialUrl: string): Promise<PublicDownloadResult> {
  const deadline = Date.now() + TOTAL_FETCH_BUDGET_MS;
  let currentUrl = initialUrl;
  const visitedUrls = new Set<string>();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const remainingBudget = deadline - Date.now();
    if (remainingBudget <= 250) {
      throw new Error('Connection timed out while downloading this file.');
    }

    const endpoint = await resolveSafePublicEndpoint(currentUrl);
    const validated = endpoint.url;
    const canonicalHop = validated.toString();
    if (visitedUrls.has(canonicalHop)) {
      throw new Error('This website redirected in a loop.');
    }
    visitedUrls.add(canonicalHop);

    const res = await requestPinnedPublicUrl(
      endpoint,
      Math.min(FETCH_TIMEOUT_MS, remainingBudget),
      true,
      MAX_DOWNLOAD_BYTES,
    );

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
    const rawCd = res.headers['content-disposition'];
    return {
      finalUrl: canonicalHop,
      buffer: res.buffer,
      contentType: ((Array.isArray(rawCt) ? rawCt[0] : rawCt) || 'application/octet-stream').trim(),
      contentDisposition: (Array.isArray(rawCd) ? rawCd[0] : rawCd) || null,
      rawBytes: res.buffer.byteLength,
    };
  }

  throw new Error('Too many redirects while downloading this file.');
}

export function safeDownloadFilename(raw: string): string {
  const cleaned = raw
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    // eslint-disable-next-line no-control-regex -- strip control chars from download names
    ?.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .trim();
  return (cleaned || 'download').slice(0, 180);
}

export function contentDispositionFor(filename: string): string {
  const asciiFallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${asciiFallback || 'download'}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
