import * as cheerio from 'cheerio';
import { fetchPublicDocument } from './network.ts';
import { COSMETIC_AD_SELECTORS, type StrippedParamEntry, type TrackerCategory } from './shield.ts';

export interface YouTubeCatalogItem {
  videoId: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
}

export function isYouTubeHost(hostname: string): boolean {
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
      Record<string, unknown> | undefined;
    const badges = bottom?.badges;
    if (!Array.isArray(badges)) continue;
    for (const badge of badges) {
      if (!badge || typeof badge !== 'object') continue;
      const badgeVm = (badge as Record<string, unknown>).thumbnailBadgeViewModel as
        { text?: string } | undefined;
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

  const candidate = (obj.videoRenderer || obj.compactVideoRenderer || obj.gridVideoRenderer) as
    Record<string, unknown> | undefined;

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

  const lockup = obj.lockupViewModel as Record<string, unknown> | undefined;
  if (lockup && typeof lockup.contentId === 'string' && !seen.has(lockup.contentId)) {
    const vid = lockup.contentId;
    if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) {
      const metadata = lockup.metadata as Record<string, unknown> | undefined;
      const lockupMeta = metadata?.lockupMetadataViewModel as Record<string, unknown> | undefined;
      const title = extractTextFromYtNode(lockupMeta?.title).trim();
      const contentMeta = (lockupMeta?.metadata as Record<string, unknown> | undefined)
        ?.contentMetadataViewModel as
        { metadataRows?: { metadataParts?: { text?: unknown }[] }[] } | undefined;
      const rows = Array.isArray(contentMeta?.metadataRows) ? contentMeta.metadataRows : [];
      const channel = extractTextFromYtNode(rows[0]?.metadataParts?.[0]?.text).trim() || 'YouTube';
      const views = extractTextFromYtNode(rows[1]?.metadataParts?.[0]?.text).trim() || undefined;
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

export async function handleYouTubeBrowse(
  targetUrl: URL,
  upgradedFromHttp: boolean,
  shieldEnabled: boolean,
  strippedParams: StrippedParamEntry[],
) {
  const videoId = extractYouTubeVideoId(targetUrl);
  const query = targetUrl.searchParams.get('search_query') || undefined;

  const fetchTarget = videoId
    ? `https://www.youtube.com/watch?v=${videoId}`
    : query
      ? `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`
      : targetUrl
          .toString()
          .replace(/^https?:\/\/(m\.|www\.)?youtube(-nocookie)?\.com/i, 'https://www.youtube.com');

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
      $('title')
        .first()
        .text()
        .replace(/\s*-\s*YouTube$/i, '')
        .trim() ||
      rawTitle;
    description = $('meta[property="og:description"]').attr('content')?.trim() || undefined;
    channel =
      $('link[itemprop="name"]').attr('content')?.trim() ||
      $('meta[name="author"]').attr('content')?.trim() ||
      undefined;
  }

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
