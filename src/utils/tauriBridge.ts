export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NativeViewportPane {
  tabId: string;
  rect: ViewportRect;
}

export interface NativeNavEvent {
  tabId: string;
  url: string;
  phase: 'started' | 'finished' | 'error';
  generation?: number;
  title?: string;
  blockedCount?: number;
}

export interface NativeHttpBlockedEvent {
  tabId: string;
  url: string;
  generation?: number;
}

export interface NativeTitleEvent {
  tabId: string;
  title: string;
  generation?: number;
}

export interface NativeOpenTabEvent {
  url: string;
  sourceTabId: string;
  generation?: number;
}

export interface NativeDownloadDanger {
  level: 'dangerous' | 'warning';
  reason: string;
}

export type NativeDownloadStatus =
  'started' | 'progress' | 'paused' | 'resumed' | 'finished' | 'failed' | 'cancelled' | 'blocked';

export interface NativeDownloadEvent {
  id: string;
  tabId?: string | null;
  fileName: string;
  status: NativeDownloadStatus;
  path?: string | null;
  url?: string | null;
  isPrivate?: boolean;
  startedAt?: number;
  completedAt?: number | null;
  receivedBytes?: number;
  totalBytes?: number | null;
  speedBytesPerSec?: number | null;
  danger?: NativeDownloadDanger | null;
  mimeType?: string | null;
  /** True when the download is waiting for the user to pick a save location. */
  awaitingPath?: boolean;
}

export interface NativeFindStatsEvent {
  tabId: string;
  count: number;
  active: number;
}

export interface NativeDownloadMeta {
  fileName: string;
  contentType: string;
  totalBytes: number | null;
  finalUrl: string;
  danger: NativeDownloadDanger | null;
}

export interface NativePrivacySettingsPayload {
  shieldEnabled: boolean;
  httpsOnly: boolean;
  cosmeticBlocking: boolean;
  stripTrackingParams: boolean;
  lowBandwidth: boolean;
  disabledHosts: string[];
  blockDangerousDownloads?: boolean;
  askWhereToSave?: boolean;
  proxyUrl?: string | null;
  blockCanvasFingerprint?: boolean;
  blockAudioFingerprint?: boolean;
  blockWebRtcLocalIp?: boolean;
}

export interface NativeCapabilities {
  downloads: boolean;
  zoom: boolean;
  incognito: boolean;
  childWebviews: boolean;
}

interface TauriInternals {
  invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
    __TAURI__?: {
      core?: {
        invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
      opener?: {
        openUrl: (url: string) => Promise<void>;
      };
      event?: {
        listen: <T = unknown>(
          event: string,
          handler: (event: { payload: T }) => void,
        ) => Promise<() => void>;
      };
    };
  }
}

export function isNativeTauri(): boolean {
  return (
    typeof window !== 'undefined' &&
    (Boolean(window.__TAURI_INTERNALS__) || Boolean(window.__TAURI__?.core))
  );
}

async function invokeTauri<T = void>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T | undefined> {
  if (!isNativeTauri()) return undefined;
  try {
    if (window.__TAURI__?.core?.invoke) {
      return await window.__TAURI__.core.invoke<T>(cmd, args);
    }
    if (window.__TAURI_INTERNALS__?.invoke) {
      return await window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
    }
  } catch (err) {
    console.warn(`[Neel Native] Command "${cmd}" failed:`, err);
  }
  return undefined;
}

async function invokeTauriRequired<T = void>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!isNativeTauri()) {
    throw new Error('Native bridge is unavailable.');
  }
  if (window.__TAURI__?.core?.invoke) {
    return await window.__TAURI__.core.invoke<T>(cmd, args);
  }
  if (window.__TAURI_INTERNALS__?.invoke) {
    return await window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
  }
  throw new Error('Native command bridge is unavailable.');
}

async function listenTauriEvent<T>(
  eventName: string,
  callback: (payload: T) => void,
): Promise<() => void> {
  if (!isNativeTauri() || !window.__TAURI__?.event?.listen) {
    return () => {};
  }
  try {
    return await window.__TAURI__.event.listen<T>(eventName, (event) => {
      if (event?.payload !== undefined) {
        callback(event.payload);
      }
    });
  } catch {
    return () => {};
  }
}

export async function openNativeTab(params: {
  tabId: string;
  url: string;
  rect: ViewportRect;
  privateMode: boolean;
  muted?: boolean;
  generation?: number;
  allowHttpFallback?: boolean;
}) {
  return invokeTauriRequired('open_native_tab', {
    tabId: params.tabId,
    url: params.url,
    rect: params.rect,
    privateMode: params.privateMode,
    muted: Boolean(params.muted),
    generation: params.generation,
    allowHttpFallback: Boolean(params.allowHttpFallback),
  });
}

export async function syncNativeViewport(params: {
  panes: NativeViewportPane[];
  visible: boolean;
}) {
  return invokeTauri('sync_native_viewport', {
    panes: params.panes,
    visible: params.visible,
  });
}

export async function setNativeTabMuted(tabId: string, muted: boolean) {
  return invokeTauri('set_tab_muted', { tabId, muted });
}

export async function setNativeTabZoom(tabId: string, zoom: number) {
  return invokeTauri('set_tab_zoom', { tabId, zoom });
}

export async function reloadNativeTab(tabId: string, generation?: number) {
  return invokeTauri('reload_native_tab', { tabId, generation });
}

export async function closeNativeTab(tabId: string) {
  return invokeTauri('close_native_tab', { tabId });
}

export async function sleepNativeTab(tabId: string) {
  return invokeTauri('sleep_tab', { tabId });
}

export async function wakeNativeTab(params: {
  tabId: string;
  url: string;
  rect: ViewportRect;
  privateMode: boolean;
  muted?: boolean;
  generation?: number;
  allowHttpFallback?: boolean;
}) {
  return invokeTauri('wake_tab', {
    tabId: params.tabId,
    url: params.url,
    rect: params.rect,
    privateMode: params.privateMode,
    muted: Boolean(params.muted),
    generation: params.generation,
    allowHttpFallback: params.allowHttpFallback,
  });
}

export async function setNativePrivacySettings(settings: NativePrivacySettingsPayload) {
  return invokeTauri('set_privacy_settings', { settings });
}

export async function getNativeCapabilities(): Promise<NativeCapabilities | null> {
  return (await invokeTauri<NativeCapabilities>('native_capabilities')) ?? null;
}

export async function burnNativeSession() {
  return invokeTauriRequired('burn_session');
}

export async function isNativeWindowMaximized(): Promise<boolean> {
  return (await invokeTauri<boolean>('get_window_maximized')) ?? false;
}

export async function minimizeNativeWindow() {
  return invokeTauri('minimize_window');
}

export async function toggleNativeWindowMaximize(): Promise<boolean> {
  return (await invokeTauri<boolean>('toggle_maximize_window')) ?? false;
}

export async function closeNativeWindow() {
  return invokeTauri('close_window');
}

export function listenNativeNav(callback: (payload: NativeNavEvent) => void): Promise<() => void> {
  return listenTauriEvent<NativeNavEvent>('neel:native-nav', callback);
}

export function listenNativeTitle(
  callback: (payload: NativeTitleEvent) => void,
): Promise<() => void> {
  return listenTauriEvent<NativeTitleEvent>('neel:native-title', callback);
}

export function listenNativeOpenTab(
  callback: (payload: NativeOpenTabEvent) => void,
): Promise<() => void> {
  return listenTauriEvent<NativeOpenTabEvent>('neel:native-open-tab', callback);
}

export function listenNativeHttpBlocked(
  callback: (payload: NativeHttpBlockedEvent) => void,
): Promise<() => void> {
  return listenTauriEvent<NativeHttpBlockedEvent>('neel:native-http-blocked', callback);
}

export function listenNativeDownload(
  callback: (payload: NativeDownloadEvent) => void,
): Promise<() => void> {
  return listenTauriEvent<NativeDownloadEvent>('neel:native-download', callback);
}

export async function openDownloadedFile(path: string): Promise<void> {
  await invokeTauriRequired<void>('open_downloaded_file', { path });
}

export async function revealDownloadedFile(path: string): Promise<void> {
  await invokeTauriRequired<void>('reveal_downloaded_file', { path });
}

export async function getDownloadFolder(): Promise<string | null> {
  return (await invokeTauri<string>('get_download_folder')) ?? null;
}

export async function pickDownloadFolder(): Promise<string | null> {
  return (await invokeTauri<string | null>('pick_download_folder')) ?? null;
}

export async function setDownloadFolder(path: string): Promise<void> {
  await invokeTauriRequired<void>('set_download_folder', { path });
}

/** Probe a download URL (size, type, danger) without transferring the body. */
export async function downloadMeta(url: string): Promise<NativeDownloadMeta | null> {
  return (await invokeTauri<NativeDownloadMeta>('download_meta', { url })) ?? null;
}

/** Start (or re-start after a block/path pick) a managed native download. */
export async function downloadStart(params: {
  id: string;
  url: string;
  path?: string | null;
  fileName?: string;
  isPrivate?: boolean;
  confirmDanger?: boolean;
}): Promise<void> {
  await invokeTauriRequired<void>('download_start', {
    id: params.id,
    url: params.url,
    path: params.path ?? null,
    fileName: params.fileName ?? null,
    isPrivate: Boolean(params.isPrivate),
    confirmDanger: Boolean(params.confirmDanger),
  });
}

export async function downloadPause(id: string): Promise<void> {
  await invokeTauriRequired<void>('download_pause', { id });
}

export async function downloadResume(id: string): Promise<void> {
  await invokeTauriRequired<void>('download_resume', { id });
}

export async function downloadCancel(id: string): Promise<void> {
  await invokeTauriRequired<void>('download_cancel', { id });
}

/** Drop a blocked/awaiting download server-side (no file is written). */
export async function downloadDiscard(id: string): Promise<void> {
  await invokeTauri('download_discard', { id });
}

/** Native "save as" dialog; returns the full file path or null if cancelled. */
export async function pickDownloadPath(suggestedName: string): Promise<string | null> {
  return (await invokeTauri<string | null>('pick_download_path', { suggestedName })) ?? null;
}

/** Save the tab's page as a PDF at the given path (Windows native mode). */
export async function printTabToPdf(tabId: string, path: string): Promise<void> {
  await invokeTauri('print_tab_to_pdf', { tabId, path });
}

/** Save the tab's page as a PNG screenshot at the given path (Windows native mode). */
export async function captureTabScreenshot(tabId: string, path: string): Promise<void> {
  await invokeTauri('capture_tab_screenshot', { tabId, path });
}

export function listenNativeWindowResize(callback: () => void): Promise<() => void> {
  return listenTauriEvent<unknown>('neel:window-resized', () => callback());
}

export async function findInPage(
  tabId: string,
  query: string,
  direction: 'set' | 'next' | 'prev',
): Promise<void> {
  await invokeTauriRequired<void>('find_in_page', { tabId, query, direction });
}

export function listenNativeFindStats(
  callback: (payload: NativeFindStatsEvent) => void,
): Promise<() => void> {
  return listenTauriEvent<NativeFindStatsEvent>('neel:find-stats', callback);
}
