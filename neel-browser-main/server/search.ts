import * as cheerio from 'cheerio';
import { NEEL_USER_AGENT } from './config.ts';
import { stripTrackingQueryParams } from './shield.ts';

interface SearchResultEntry {
  title: string;
  url: string;
  displayUrl: string;
  snippet: string;
  source: 'web' | 'encyclopedia';
}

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

export async function runPrivateSearch(
  query: string,
  preferredLabel?: string,
  reroutedFrom?: string,
) {
  const startTime = Date.now();
  const results: SearchResultEntry[] = [];
  let provider = preferredLabel || 'DuckDuckGo Private HTML';
  let instantSummary:
    { title: string; description: string; url: string; extract: string } | undefined;

  const ddgPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
        headers: {
          'User-Agent': NEEL_USER_AGENT,
          Accept: 'text/html',
          'Accept-Language': 'en-US,en;q=0.9',
          DNT: '1',
        },
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const html = await res.text();
      const $ = cheerio.load(html);
      const parsedItems: SearchResultEntry[] = [];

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
      if (!res.ok) return { items: [] as SearchResultEntry[], summary: undefined };
      const data = (await res.json()) as {
        query?: {
          search?: { title: string; snippet: string }[];
        };
      };
      const items: SearchResultEntry[] = [];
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
      return { items: [] as SearchResultEntry[], summary: undefined };
    } finally {
      clearTimeout(timer);
    }
  })();

  const [ddgResults, wikiData] = await Promise.all([ddgPromise, wikiPromise]);

  const usedWikiFallback = ddgResults.length === 0 && wikiData.items.length > 0;

  if (ddgResults.length > 0) {
    results.push(...ddgResults);
    instantSummary = wikiData.summary;
  } else if (usedWikiFallback) {
    provider = 'Wikipedia OpenSearch (Private Fallback)';
    results.push(...wikiData.items);
    instantSummary = wikiData.summary;
  }

  let notice: string | undefined;
  if (usedWikiFallback) {
    notice = reroutedFrom
      ? `DuckDuckGo was unavailable, so these results come from Wikipedia instead of ${reroutedFrom}.`
      : 'DuckDuckGo was unavailable, so these results come from Wikipedia.';
  } else if (reroutedFrom) {
    notice = `Your ${reroutedFrom} search was rerouted through private DuckDuckGo results.`;
  }

  if (results.length === 0) {
    notice = reroutedFrom
      ? `No results were found for this ${reroutedFrom} search, and the private DuckDuckGo and Wikipedia fallbacks were unavailable.`
      : 'No results were found, and the private search fallback was unavailable. Please try again.';
  }

  return {
    query,
    provider,
    durationMs: Date.now() - startTime,
    results,
    instantSummary,
    notice,
  };
}

export function detectSearchEngineUrl(
  urlObj: URL,
): { query: string; label: string; engine: string } | null {
  const host = urlObj.hostname.toLowerCase();
  const q = urlObj.searchParams.get('q')?.trim();
  const queryParam = urlObj.searchParams.get('query')?.trim();
  const p = urlObj.searchParams.get('p')?.trim();

  if ((host === 'google.com' || host === 'www.google.com') && q) {
    return {
      query: q,
      label: 'Private Search Fallback (Google Request Shielded)',
      engine: 'Google',
    };
  }
  if (
    (host === 'duckduckgo.com' ||
      host === 'www.duckduckgo.com' ||
      host === 'html.duckduckgo.com') &&
    q
  ) {
    return { query: q, label: 'DuckDuckGo Private Search', engine: '' };
  }
  if (host === 'search.brave.com' && q) {
    return { query: q, label: 'Brave Search (Private Proxy)', engine: 'Brave' };
  }
  if ((host === 'startpage.com' || host === 'www.startpage.com') && (queryParam || q)) {
    return {
      query: (queryParam || q)!,
      label: 'Startpage Private Search',
      engine: 'Startpage',
    };
  }
  if ((host === 'ecosia.org' || host === 'www.ecosia.org') && q) {
    return { query: q, label: 'Ecosia Search (Private Proxy)', engine: 'Ecosia' };
  }
  if ((host === 'qwant.com' || host === 'www.qwant.com') && q) {
    return { query: q, label: 'Qwant Private Search', engine: 'Qwant' };
  }
  if ((host === 'kagi.com' || host === 'www.kagi.com') && q) {
    return { query: q, label: 'Kagi Search (Private Proxy)', engine: 'Kagi' };
  }
  if ((host === 'bing.com' || host === 'www.bing.com') && q) {
    return { query: q, label: 'Bing Search (Private Proxy)', engine: 'Bing' };
  }
  if (host === 'search.yahoo.com' && p) {
    return { query: p, label: 'Yahoo Search (Private Proxy)', engine: 'Yahoo' };
  }
  if ((host === 'perplexity.ai' || host === 'www.perplexity.ai') && q) {
    return { query: q, label: 'Perplexity Search (Private Proxy)', engine: 'Perplexity' };
  }
  return null;
}
