import type * as cheerio from 'cheerio';

export type ReaderBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string }
  | { type: 'image'; src: string; alt: string };

const READER_IGNORE_ANCESTOR_SELECTOR =
  'script, style, nav, footer, header, aside, form, button, svg, iframe, noscript, template, .sidebar, .nav, .menu, .cookie, .banner, .advertisement, .ad, [role="navigation"], [role="banner"], [role="complementary"]';

export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function safeResolveUrl(raw: string | undefined, base: URL): string | null {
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

export function isSafeImageSrc(raw: string | undefined, base: URL): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^data:image\/(png|jpeg|jpg|gif|webp|avif);base64,/i.test(trimmed)) {
    return trimmed;
  }
  return safeResolveUrl(trimmed, base);
}

export function resolveSrcsetAttr(rawSrcset: string, base: URL): string | null {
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

export function sanitizeCssUrls(css: string, base: URL): string {
  const stripped = css.replace(/expression\s*\(/gi, 'invalid(').replace(/javascript\s*:/gi, '');
  return stripped.replace(
    /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi,
    (full, _quote: string, raw: string) => {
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
    },
  );
}

export function extractReaderArticle($: cheerio.CheerioAPI, baseUrl: URL, pageTitle: string) {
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
