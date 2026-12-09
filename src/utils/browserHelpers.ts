import type {
  BrowserSettings,
  BrowserTab,
  BrowserWorkspace,
  HaloColor,
  SearchEngineId,
} from '../types/browser';

export const INTERNAL_ROUTES = {
  NEWTAB: 'neel://newtab',
  BOOKMARKS: 'neel://bookmarks',
  HISTORY: 'neel://history',
  DOWNLOADS: 'neel://downloads',
  SETTINGS: 'neel://settings',
} as const;

export const DEFAULT_SETTINGS: BrowserSettings = {
  theme: 'system',
  tabPosition: 'top',
  haloColor: 'sky',
  minTabWidthPx: 150,
  shieldEnabled: true,
  httpsOnly: true,
  cosmeticBlocking: true,
  stripTrackingParams: true,
  lowBandwidth: false,
  searchEngine: 'duckduckgo',
  autoSleepMinutes: 15,
  shieldDisabledHosts: [],
  blockDangerousDownloads: true,
  askWhereToSave: false,
  autoOpenDownloads: false,
  proxyEnabled: false,
  proxyUrl: '',
  tabDiscard: {
    enabled: false,
    idleMinutes: 30,
    discardOnBattery: true,
  },
  privacy: {
    stripTrackingParams: true,
    cookieAutoDelete: false,
    globalPrivacyControl: false,
    referrerPolicy: 'strict-origin-when-cross-origin',
    blockCanvasFingerprint: false,
    blockAudioFingerprint: false,
    blockWebRTCLocalIP: false,
    dohEnabled: false,
    dohProvider: 'https://dns.google/dns-query',
  },
  readerTheme: {
    font: 'sans-serif',
    fontSize: 18,
    lineSpacing: 1.6,
    columnWidth: 650,
    bgColor: '#ffffff',
    textColor: '#1a1a1a',
  },
  passwordGenerator: {
    length: 16,
    includeUppercase: true,
    includeLowercase: true,
    includeNumbers: true,
    includeSymbols: true,
    excludeAmbiguous: true,
  },
  mouseGesture: {
    enabled: false,
    gestures: {},
  },
  performance: {
    batterySaver: false,
    memoryLimitMb: 0,
    preloadPages: false,
    dnsPrefetch: false,
    hardwareAcceleration: true,
    tabPriority: {},
  },
};

export const MIN_TAB_WIDTH_RANGE = { min: 100, max: 240, step: 10 } as const;

export const DEFAULT_WORKSPACES: BrowserWorkspace[] = [
  { id: 'ws-personal', name: 'Personal', icon: 'home' },
  { id: 'ws-work', name: 'Work', icon: 'briefcase' },
  { id: 'ws-research', name: 'Research', icon: 'book' },
];

export const DEFAULT_WORKSPACE_ID = DEFAULT_WORKSPACES[0].id;

export const HALO_COLOR_OPTIONS: { id: HaloColor; label: string; swatch: string }[] = [
  { id: 'sky', label: 'Sky Blue', swatch: '#38bdf8' },
  { id: 'indigo', label: 'Indigo', swatch: '#6366f1' },
  { id: 'mint', label: 'Mint', swatch: '#34d399' },
  { id: 'amber', label: 'Amber', swatch: '#fbbf24' },
  { id: 'rose', label: 'Rose', swatch: '#fb7185' },
  { id: 'silver', label: 'Silver', swatch: '#94a3b8' },
];

let tabSeq = 1;

export function isInternalUrl(url: string): boolean {
  return url.toLowerCase().startsWith('neel://');
}

export function getInternalTitle(url: string): string {
  const normalized = url.toLowerCase();
  if (normalized === INTERNAL_ROUTES.BOOKMARKS) return 'Bookmarks';
  if (normalized === INTERNAL_ROUTES.HISTORY) return 'History';
  if (normalized === INTERNAL_ROUTES.DOWNLOADS) return 'Downloads';
  if (normalized === INTERNAL_ROUTES.SETTINGS) return 'Settings';
  return 'New Tab';
}

export function formatDownloadSpeed(bytesPerSec: number | null): string {
  if (bytesPerSec === null || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function downloadProgressPercent(item: {
  receivedBytes: number;
  totalBytes: number | null;
}): number | null {
  if (!item.totalBytes || item.totalBytes <= 0) return null;
  return Math.min(100, Math.round((item.receivedBytes / item.totalBytes) * 100));
}

export function createBrowserTab(options?: {
  url?: string;
  isPrivate?: boolean;
  workspaceId?: string;
}): BrowserTab {
  const url = options?.url || INTERNAL_ROUTES.NEWTAB;
  const isPrivate = Boolean(options?.isPrivate);
  const workspaceId = options?.workspaceId || DEFAULT_WORKSPACE_ID;
  const title = isInternalUrl(url) ? getInternalTitle(url) : getHostnameLabel(url) || 'New Tab';

  return {
    id: `tab-${Date.now()}-${tabSeq++}`,
    workspaceId,
    title,
    url,
    isPrivate,
    isSleeping: false,
    isPinned: false,
    isMuted: false,
    readerMode: false,
    status: isInternalUrl(url) ? 'idle' : 'loading',
    historyStack: [{ url, title }],
    historyIndex: 0,
    browseData: null,
    httpsWarning: null,
    errorMessage: null,
    lastActiveAt: Date.now(),
    estimatedRamMb: isInternalUrl(url) ? 8 : 48,
  };
}

export interface SearchEngineOption {
  id: SearchEngineId;
  label: string;
  shortLabel: string;
  group: 'privacy' | 'general' | 'specialized';
  buildUrl: (encodedQuery: string) => string;
}

export const SEARCH_ENGINES: SearchEngineOption[] = [
  {
    id: 'duckduckgo',
    label: 'DuckDuckGo',
    shortLabel: 'DuckDuckGo',
    group: 'privacy',
    buildUrl: (q) => `https://duckduckgo.com/?q=${q}`,
  },
  {
    id: 'brave',
    label: 'Brave Search',
    shortLabel: 'Brave',
    group: 'privacy',
    buildUrl: (q) => `https://search.brave.com/search?q=${q}`,
  },
  {
    id: 'startpage',
    label: 'Startpage',
    shortLabel: 'Startpage',
    group: 'privacy',
    buildUrl: (q) => `https://www.startpage.com/do/dsearch?query=${q}`,
  },
  {
    id: 'ecosia',
    label: 'Ecosia',
    shortLabel: 'Ecosia',
    group: 'privacy',
    buildUrl: (q) => `https://www.ecosia.org/search?q=${q}`,
  },
  {
    id: 'qwant',
    label: 'Qwant',
    shortLabel: 'Qwant',
    group: 'privacy',
    buildUrl: (q) => `https://www.qwant.com/?q=${q}`,
  },
  {
    id: 'kagi',
    label: 'Kagi',
    shortLabel: 'Kagi',
    group: 'privacy',
    buildUrl: (q) => `https://kagi.com/search?q=${q}`,
  },
  {
    id: 'google',
    label: 'Google',
    shortLabel: 'Google',
    group: 'general',
    buildUrl: (q) => `https://www.google.com/search?q=${q}`,
  },
  {
    id: 'bing',
    label: 'Bing',
    shortLabel: 'Bing',
    group: 'general',
    buildUrl: (q) => `https://www.bing.com/search?q=${q}`,
  },
  {
    id: 'yahoo',
    label: 'Yahoo Search',
    shortLabel: 'Yahoo',
    group: 'general',
    buildUrl: (q) => `https://search.yahoo.com/search?p=${q}`,
  },
  {
    id: 'perplexity',
    label: 'Perplexity',
    shortLabel: 'Perplexity',
    group: 'specialized',
    buildUrl: (q) => `https://www.perplexity.ai/search?q=${q}`,
  },
  {
    id: 'wikipedia',
    label: 'Wikipedia',
    shortLabel: 'Wikipedia',
    group: 'specialized',
    buildUrl: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`,
  },
  {
    id: 'youtube',
    label: 'YouTube',
    shortLabel: 'YouTube',
    group: 'specialized',
    buildUrl: (q) => `https://www.youtube.com/results?search_query=${q}`,
  },
];

export function getSearchEngineOption(id: SearchEngineId): SearchEngineOption {
  return SEARCH_ENGINES.find((item) => item.id === id) ?? SEARCH_ENGINES[0];
}

/** Mirrors the Shield's tracking-param list (shared/shield-rules.json). */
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

/** Remove tracking query parameters (utm_*, fbclid, ...) from a URL. */
export function stripTrackingParamsFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const kept = [...parsed.searchParams.entries()].filter(([key]) => {
      const lower = key.toLowerCase();
      return !lower.startsWith('utm_') && !TRACKING_QUERY_PARAMS.has(lower);
    });
    parsed.search = '';
    for (const [key, value] of kept) parsed.searchParams.append(key, value);
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function resolveAddressInput(raw: string, searchEngine: SearchEngineId): string {
  const trimmed = raw.trim();
  if (!trimmed) return INTERNAL_ROUTES.NEWTAB;

  if (/^neel:\/\//i.test(trimmed)) {
    const lower = trimmed.toLowerCase();
    if (
      lower === INTERNAL_ROUTES.NEWTAB ||
      lower === INTERNAL_ROUTES.BOOKMARKS ||
      lower === INTERNAL_ROUTES.HISTORY ||
      lower === INTERNAL_ROUTES.DOWNLOADS ||
      lower === INTERNAL_ROUTES.SETTINGS
    ) {
      return lower;
    }
    return INTERNAL_ROUTES.NEWTAB;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const hasSpaces = /\s/.test(trimmed);
  const looksLikeDomain =
    !hasSpaces &&
    (/^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?)*\.(?:[\p{L}]{2,}|xn--[a-z0-9-]+)(?::[0-9]{1,5})?(?:[/?#][^\s]*)?$/iu.test(
      trimmed,
    ) ||
      /^(?:\d{1,3}\.){3}\d{1,3}(?::[0-9]{1,5})?(?:[/?#][^\s]*)?$/.test(trimmed));

  if (looksLikeDomain) {
    return `https://${trimmed}`;
  }

  const encoded = encodeURIComponent(trimmed);
  const engine = SEARCH_ENGINES.find((item) => item.id === searchEngine) ?? SEARCH_ENGINES[0];
  return engine.buildUrl(encoded);
}

export function upgradeHttpUrlToHttps(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:') return raw;
    if (parsed.port === '80') parsed.port = '';
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return raw;
  }
}

export function getHostnameLabel(url: string): string {
  if (!url || isInternalUrl(url)) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function estimateTabRamMb(tab: BrowserTab): number {
  if (tab.isSleeping) return 1.2;
  if (isInternalUrl(tab.url)) return 8.4;
  const htmlKb = (tab.browseData?.shieldReport.cleanedHtmlBytes ?? 60000) / 1024;
  return Number((36 + Math.min(44, htmlKb * 0.14)).toFixed(1));
}

/** Extracts a Chrome-style text fragment from a URL (#:~:text=...).
 * Returns the decoded text to search for, or undefined if none present. */
export function extractTextFragment(url: string): string | undefined {
  try {
    const hash = new URL(url).hash;
    const match = hash.match(/#~:text=([^&]*)/);
    if (!match) return undefined;
    const text = decodeURIComponent(match[1]).replace(/,.*$/, '').trim();
    return text || undefined;
  } catch {
    return undefined;
  }
}

/** Strips the text fragment from a URL so the server never sees it. */
export function stripTextFragment(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = parsed.hash.replace(/~:text=[^&]*/, '');
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Common unit conversions for instant answers. */
type ConversionTable = Record<string, Record<string, number | ((n: number) => number)>>;
const UNIT_CONVERSIONS: ConversionTable = {
  km: { mi: 0.621371, m: 1000, cm: 100000 },
  mi: { km: 1.60934, m: 1609.34, cm: 160934 },
  m: { km: 0.001, mi: 0.000621371, cm: 100 },
  cm: { km: 0.00001, mi: 0.00000621371, m: 0.01 },
  kg: { lb: 2.20462, g: 1000 },
  lb: { kg: 0.453592, g: 453.592 },
  g: { kg: 0.001, lb: 0.00220462 },
  c: { f: (c: number) => c * 1.8 + 32 },
  f: { c: (f: number) => (f - 32) / 1.8 },
};

const UNIT_ALIASES: Record<string, string> = {
  kilometers: 'km',
  kilometer: 'km',
  kilometres: 'km',
  miles: 'mi',
  mile: 'mi',
  meters: 'm',
  metre: 'm',
  metres: 'm',
  centimeters: 'cm',
  centimetre: 'cm',
  centimetres: 'cm',
  kilograms: 'kg',
  kilogram: 'kg',
  pounds: 'lb',
  pound: 'lb',
  grams: 'g',
  gram: 'g',
  celsius: 'c',
  fahrenheit: 'f',
};

/** Try to evaluate a simple math expression safely. */
export function evaluateMath(expr: string): number | null {
  const cleaned = expr.replace(/[^0-9+\-*/().^ ]/g, '');
  if (!/^[0-9+\-*/().^ ]+$/.test(cleaned)) return null;
  try {
    const fn = new Function('return ' + cleaned.replace(/\^/g, '**'));
    const result = fn();
    if (typeof result === 'number' && Number.isFinite(result)) return result;
  } catch {
    // ignore
  }
  return null;
}

/** Try unit conversion: "10 km to mi", "100 c to f". Returns result string or null. */
export function convertUnits(expr: string): string | null {
  const match = expr.match(/^([\d.]+)\s*([a-zA-Z]+)\s*to\s*([a-zA-Z]+)$/);
  if (!match) return null;
  const value = parseFloat(match[1]);
  const from = UNIT_ALIASES[match[2].toLowerCase()] ?? match[2].toLowerCase();
  const to = UNIT_ALIASES[match[3].toLowerCase()] ?? match[3].toLowerCase();
  const table = UNIT_CONVERSIONS[from];
  if (!table) return null;
  const rate = table[to];
  if (typeof rate === 'number') {
    const result = value * rate;
    return `${value} ${match[2]} = ${result} ${match[3]}`;
  }
  if (rate && typeof rate === 'function') {
    const result = rate(value);
    return `${value}°${match[2].toUpperCase()} = ${result.toFixed(1)}°${match[3].toUpperCase()}`;
  }
  return null;
}

/** Detect if a query looks like a math expression. */
export function isMathQuery(q: string): boolean {
  return /^[\d\s+\-*/().^%]+$/.test(q.trim()) && /[\d]/.test(q.trim());
}
