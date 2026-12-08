export type ThemePreference = 'system' | 'light' | 'dark';
export type TabPosition = 'top' | 'left' | 'right' | 'bottom';
export type HaloColor = 'sky' | 'indigo' | 'mint' | 'amber' | 'rose' | 'silver';
export type WorkspaceIconId =
  'home' | 'briefcase' | 'book' | 'code' | 'globe' | 'sparkles' | (string & {});

export interface BrowserWorkspace {
  id: string;
  name: string;
  icon: WorkspaceIconId;
}

export type SearchEngineId =
  | 'duckduckgo'
  | 'brave'
  | 'startpage'
  | 'ecosia'
  | 'qwant'
  | 'kagi'
  | 'google'
  | 'bing'
  | 'yahoo'
  | 'wikipedia'
  | 'youtube'
  | 'perplexity';

export type TrackerCategory =
  | 'Analytics'
  | 'Advertising'
  | 'Social & Pixels'
  | 'Fingerprinting'
  | 'Third-Party Scripts'
  | 'Page Scripts'
  | 'Media';

export interface BlockedItem {
  id: string;
  host: string;
  target: string;
  category: TrackerCategory;
  reason: string;
  estimatedBytes: number;
}

export interface StrippedParam {
  name: string;
  valuePreview: string;
  source: 'request' | 'link';
}

export interface ShieldReport {
  blockedItems: BlockedItem[];
  strippedParams: StrippedParam[];
  strippedCookieHeaders: number;
  cosmeticRulesInjected: number;
  rawHtmlBytes: number;
  cleanedHtmlBytes: number;
  estimatedSavedBytes: number;
  fetchDurationMs: number;
  httpsSecure: boolean;
  upgradedFromHttp: boolean;
  shieldPausedForSite: boolean;
  lowBandwidthMode?: boolean;
  finalUrl: string;
}

export type ReaderBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string }
  | { type: 'image'; src: string; alt: string };

export interface ReaderArticle {
  title: string;
  byline?: string;
  siteName: string;
  excerpt?: string;
  readingTimeMinutes: number;
  wordCount: number;
  isReadable: boolean;
  blocks: ReaderBlock[];
}

export interface YouTubeCatalogItem {
  videoId: string;
  title: string;
  channel: string;
  duration?: string;
  views?: string;
  thumbnail: string;
}

export interface YouTubePageData {
  kind: 'watch' | 'catalog';
  query?: string;
  videoId?: string;
  title: string;
  channel?: string;
  description?: string;
  items: YouTubeCatalogItem[];
}

export interface SearchResultItem {
  title: string;
  url: string;
  displayUrl: string;
  snippet: string;
  source: 'web' | 'encyclopedia';
}

export interface SearchFallbackData {
  query: string;
  provider: string;
  durationMs: number;
  results: SearchResultItem[];
  instantSummary?: {
    title: string;
    description: string;
    url: string;
    extract: string;
  };
  notice?: string;
}

export interface BrowseResponse {
  kind: 'html' | 'youtube' | 'search';
  title: string;
  url: string;
  hostname: string;
  sanitizedHtml?: string;
  bridgeToken?: string;
  readerArticle?: ReaderArticle;
  youtubeData?: YouTubePageData;
  searchData?: SearchFallbackData;
  shieldReport: ShieldReport;
}

export interface HttpsWarningState {
  originalHttpUrl: string;
  attemptedHttpsUrl: string;
  reason: string;
}

export interface HistoryEntry {
  url: string;
  title: string;
}

export type TabStatus = 'idle' | 'loading' | 'ready' | 'error' | 'https-warning';

export interface BrowserTab {
  id: string;
  workspaceId: string;
  title: string;
  url: string;
  isPrivate: boolean;
  isSleeping: boolean;
  isPinned: boolean;
  isMuted: boolean;
  readerMode: boolean;
  status: TabStatus;
  historyStack: HistoryEntry[];
  historyIndex: number;
  browseData: BrowseResponse | null;
  httpsWarning: HttpsWarningState | null;
  errorMessage: string | null;
  lastActiveAt: number;
  estimatedRamMb: number;
  textFragment?: string;
  /** Container tab isolation ID (session/cookie isolation per container). */
  containerId?: string;
  /** Tab group membership ID. */
  groupId?: string;
}

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  createdAt: number;
}

export interface HistoryRecord {
  id: string;
  title: string;
  url: string;
  visitedAt: number;
}

export interface ReadingListItem {
  id: string;
  title: string;
  url: string;
  excerpt?: string;
  addedAt: number;
  isRead: boolean;
}

export type DownloadStatus = 'started' | 'paused' | 'finished' | 'failed' | 'cancelled' | 'blocked';

export interface DownloadDanger {
  level: 'dangerous' | 'warning';
  reason: string;
}

export interface DownloadItem {
  id: string;
  fileName: string;
  status: DownloadStatus;
  path: string | null;
  url: string | null;
  startedAt: number;
  completedAt: number | null;
  isPrivate: boolean;
  receivedBytes: number;
  totalBytes: number | null;
  speedBytesPerSec: number | null;
  danger: DownloadDanger | null;
  mimeType: string | null;
  /** Native mode: download is waiting for the user to pick a save location. */
  awaitingPath: boolean;
}

export interface BrowserSettings {
  theme: ThemePreference;
  tabPosition: TabPosition;
  haloColor: HaloColor;
  minTabWidthPx: number; // minimum width of a tab in the top bar before the strip scrolls
  shieldEnabled: boolean;
  httpsOnly: boolean;
  cosmeticBlocking: boolean;
  stripTrackingParams: boolean;
  lowBandwidth: boolean;
  searchEngine: SearchEngineId;
  autoSleepMinutes: number; // 0 = Off
  shieldDisabledHosts: string[];
  blockDangerousDownloads: boolean;
  askWhereToSave: boolean; // native app: ask for a folder on every download
  autoOpenDownloads: boolean; // open the file when a download completes
}

/** Container tab isolation (Firefox-style containers). */
export interface BrowserContainer {
  id: string;
  name: string;
  color: string; // hex color
  icon: string; // lucide icon name
}

/** Tab groups (Chrome-style). */
export interface TabGroup {
  id: string;
  name: string;
  color: string; // hex color
  collapsed: boolean;
}

/** Saved login credentials (password manager). */
export interface SavedPassword {
  id: string;
  host: string;
  username: string;
  password: string;
  createdAt: number;
  updatedAt: number;
}

/** Customizable new-tab shortcut tile (Opera-style Speed Dial). */
export interface SpeedDialItem {
  id: string;
  title: string;
  url: string;
  icon: string; // emoji or data URL
  order: number;
}
