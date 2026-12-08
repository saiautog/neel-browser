import { AlertCircle, Moon, Play, RotateCw, ShieldAlert } from 'lucide-react';
import { BookmarksPage } from './BookmarksPage';
import { DownloadsPage } from './DownloadsPage';
import { HistoryPage } from './HistoryPage';
import { LightHaloNewTab } from './LightHaloNewTab';
import { ReaderView } from './ReaderView';
import { SandboxedViewport, type SandboxedViewportHandle } from './SandboxedViewport';
import { SearchResultsView } from './SearchResultsView';
import { SettingsPage } from './SettingsPage';
import { YouTubeView } from './YouTubeView';
import type {
  BookmarkItem,
  BrowserSettings,
  BrowserTab,
  DownloadItem,
  HistoryRecord,
  SearchEngineId,
  SavedPassword,
  SpeedDialItem,
} from '../types/browser';
import { getHostnameLabel, INTERNAL_ROUTES, resolveAddressInput } from '../utils/browserHelpers';
import {
  ForwardRefExoticComponent,
  ForwardedRef,
  RefAttributes,
  forwardRef,
  useImperativeHandle,
  useRef,
} from 'react';

interface TabViewportProps {
  tab: BrowserTab;
  settings: BrowserSettings;
  bookmarks: BookmarkItem[];
  history: HistoryRecord[];
  downloads: DownloadItem[];
  nativeMode: boolean;
  downloadsSupported?: boolean;
  downloadFolder?: string | null;
  onPickDownloadFolder?: () => void;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  onChangeSearchEngine: (engine: SearchEngineId) => void;
  onNavigateInput: (tabId: string, rawInput: string) => void;
  onNavigateUrl: (
    tabId: string,
    url: string,
    options?: { pushHistory?: boolean; allowHttpFallback?: boolean },
  ) => void;
  onOpenNewTab: (isPrivate: boolean, url?: string) => void;
  onWakeTab: (tabId: string) => void;
  onReloadTab: (tabId: string) => void;
  onDownloadLink: (url: string, fileName: string, isPrivate: boolean) => void;
  onHistoryBack: (tabId: string) => void;
  onExitReader: (tabId: string) => void;
  onAddBookmark: (title: string, url: string) => void;
  onDeleteBookmark: (id: string) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
  onOpenDownload: (item: DownloadItem) => void;
  onRevealDownload: (item: DownloadItem) => void;
  onClearDownloads: () => void;
  onPauseDownload: (item: DownloadItem) => void;
  onResumeDownload: (item: DownloadItem) => void;
  onCancelDownload: (item: DownloadItem) => void;
  onKeepDownload: (item: DownloadItem) => void;
  onDiscardDownload: (item: DownloadItem) => void;
  onChooseDownloadPath: (item: DownloadItem) => void;
  /** Find in page stats bubble up from the (web) iframe. */
  onFindStats?: (count: number, active: number) => void;
  /** Selected text from a right-click on the page bubbles up here. */
  onSelection?: (text: string, x: number, y: number) => void;
  /** Toggle Picture-in-Picture on the page video. */
  onTogglePictureInPicture?: () => void;
  /** Speed Dial items for new tab page. */
  speedDial: SpeedDialItem[];
  onAddSpeedDialItem: (item: Omit<SpeedDialItem, 'id'>) => void;
  onUpdateSpeedDialItem: (id: string, patch: Partial<SpeedDialItem>) => void;
  onRemoveSpeedDialItem: (id: string) => void;
  /** Passwords */
  passwords: SavedPassword[];
  onAddPassword: (password: Omit<SavedPassword, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onRemovePassword: (id: string) => void;
}

interface TabViewportHandle {
  /** Find in page: posts into the iframe (web) — native mode is handled by the parent. */
  find: (query: string, direction: 'set' | 'next' | 'prev' | 'clear') => void;
  /** Toggle Picture-in-Picture on the page video. */
  togglePictureInPicture: () => void;
}

const TabViewportInner = forwardRef<TabViewportHandle, TabViewportProps>(
  (
    {
      tab,
      settings,
      bookmarks,
      history,
      downloads,
      nativeMode,
      downloadsSupported = true,
      downloadFolder,
      onPickDownloadFolder,
      onUpdateSettings,
      onChangeSearchEngine,
      onNavigateInput,
      onNavigateUrl,
      onOpenNewTab,
      onWakeTab,
      onReloadTab,
      onDownloadLink,
      onHistoryBack,
      onExitReader,
      onAddBookmark,
      onDeleteBookmark,
      onDeleteHistory,
      onClearHistory,
      onOpenDownload,
      onRevealDownload,
      onClearDownloads,
      onPauseDownload,
      onResumeDownload,
      onCancelDownload,
      onKeepDownload,
      onDiscardDownload,
      onChooseDownloadPath,
      onFindStats,
      onSelection,
      onTogglePictureInPicture: _onTogglePictureInPicture,
      speedDial,
      onAddSpeedDialItem,
      onUpdateSpeedDialItem,
      onRemoveSpeedDialItem,
      passwords,
      onAddPassword,
      onRemovePassword,
    }: TabViewportProps,
    ref: ForwardedRef<TabViewportHandle>,
  ) => {
    const sandboxRef = useRef<SandboxedViewportHandle | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        find: (query: string, direction: 'set' | 'next' | 'prev' | 'clear') => {
          sandboxRef.current?.find(query, direction);
        },
        togglePictureInPicture: () => {
          sandboxRef.current?.togglePictureInPicture();
        },
      }),
      [sandboxRef],
    );

    if (tab.isSleeping) {
      return (
        <div className="h-full flex items-center justify-center p-6">
          <div
            className="max-w-sm w-full p-6 rounded-lg border text-center"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Moon className="w-6 h-6 mx-auto mb-3" style={{ color: 'var(--accent-text)' }} />
            <h2
              className="font-display font-semibold text-base mb-1"
              style={{ color: 'var(--text-primary)' }}
            >
              Tab is sleeping
            </h2>
            <p className="text-xs mb-5 truncate" style={{ color: 'var(--text-muted)' }}>
              {tab.title} · Memory released
            </p>
            <button
              type="button"
              onClick={() => onWakeTab(tab.id)}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              <Play className="w-3.5 h-3.5" />
              <span>Wake Tab</span>
            </button>
          </div>
        </div>
      );
    }

    if (tab.url === INTERNAL_ROUTES.NEWTAB) {
      return (
        <LightHaloNewTab
          haloColor={settings.haloColor}
          isPrivate={tab.isPrivate}
          searchEngine={settings.searchEngine}
          onChangeSearchEngine={onChangeSearchEngine}
          onSubmitSearchOrUrl={(raw) => onNavigateInput(tab.id, raw)}
          speedDial={speedDial}
          onAddSpeedDialItem={(item) => onAddSpeedDialItem(item)}
          onUpdateSpeedDialItem={(id, patch) => onUpdateSpeedDialItem(id, patch)}
          onRemoveSpeedDialItem={(id) => onRemoveSpeedDialItem(id)}
        />
      );
    }

    if (tab.url === INTERNAL_ROUTES.BOOKMARKS) {
      return (
        <BookmarksPage
          bookmarks={bookmarks}
          onOpenUrl={(url, newTab) =>
            newTab
              ? onOpenNewTab(tab.isPrivate, url)
              : onNavigateUrl(tab.id, url, { pushHistory: true })
          }
          onAddBookmark={onAddBookmark}
          onDeleteBookmark={onDeleteBookmark}
        />
      );
    }

    if (tab.url === INTERNAL_ROUTES.HISTORY) {
      return (
        <HistoryPage
          history={history}
          onOpenUrl={(url, newTab) =>
            newTab
              ? onOpenNewTab(tab.isPrivate, url)
              : onNavigateUrl(tab.id, url, { pushHistory: true })
          }
          onDeleteEntry={onDeleteHistory}
          onClearAll={onClearHistory}
        />
      );
    }

    if (tab.url === INTERNAL_ROUTES.DOWNLOADS) {
      return (
        <DownloadsPage
          downloads={downloads}
          nativeMode={nativeMode}
          downloadsSupported={downloadsSupported}
          downloadFolder={downloadFolder}
          onOpenDownload={onOpenDownload}
          onRevealDownload={onRevealDownload}
          onClearDownloads={onClearDownloads}
          onPickDownloadFolder={onPickDownloadFolder}
          onPauseDownload={onPauseDownload}
          onResumeDownload={onResumeDownload}
          onCancelDownload={onCancelDownload}
          onKeepDownload={onKeepDownload}
          onDiscardDownload={onDiscardDownload}
          onChooseDownloadPath={onChooseDownloadPath}
        />
      );
    }

    if (tab.url === INTERNAL_ROUTES.SETTINGS) {
      return (
        <SettingsPage
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onRemoveDisabledHost={(host) =>
            onUpdateSettings({
              shieldDisabledHosts: settings.shieldDisabledHosts.filter((h) => h !== host),
            })
          }
          passwords={passwords}
          onAddPassword={onAddPassword}
          onRemovePassword={onRemovePassword}
        />
      );
    }

    if (tab.status === 'https-warning' && tab.httpsWarning) {
      return (
        <div className="h-full flex items-center justify-center p-6">
          <div
            className="max-w-lg w-full p-6 rounded-lg border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-2 mb-2" style={{ color: 'var(--amber)' }}>
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h2 className="font-display font-semibold text-base">
                Secure HTTPS connection unavailable
              </h2>
            </div>
            <p
              className="font-mono-tabular text-xs mb-3 break-all"
              style={{ color: 'var(--text-muted)' }}
            >
              {tab.httpsWarning.originalHttpUrl}
            </p>
            <p className="text-sm leading-relaxed mb-5" style={{ color: 'var(--text-secondary)' }}>
              HTTPS-Only Mode attempted to upgrade this address to an encrypted connection, but the
              remote server did not respond over HTTPS ({tab.httpsWarning.reason}). Continuing over
              plain HTTP exposes traffic in transit.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  tab.historyIndex > 0
                    ? onHistoryBack(tab.id)
                    : onNavigateUrl(tab.id, INTERNAL_ROUTES.NEWTAB, { pushHistory: false })
                }
                className="h-8 px-4 rounded-md text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                Go Back Safely
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigateUrl(tab.id, tab.httpsWarning!.originalHttpUrl, {
                    pushHistory: false,
                    allowHttpFallback: true,
                  })
                }
                className="h-8 px-4 rounded-md border text-xs font-medium cursor-pointer hover:bg-[var(--bg-surface-hover)]"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              >
                Continue to HTTP Anyway
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (tab.status === 'error') {
      return (
        <div className="h-full flex items-center justify-center p-6">
          <div
            className="max-w-md w-full p-6 rounded-lg border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-2 mb-2" style={{ color: 'var(--danger)' }}>
              <AlertCircle className="w-4 h-4 shrink-0" />
              <h2 className="font-display font-semibold text-sm">Page could not be loaded</h2>
            </div>
            <p
              className="font-mono-tabular text-xs mb-2 break-all"
              style={{ color: 'var(--text-muted)' }}
            >
              {tab.url}
            </p>
            <p className="text-xs leading-relaxed mb-4" style={{ color: 'var(--text-secondary)' }}>
              {tab.errorMessage || 'Unable to connect to the destination server.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onReloadTab(tab.id)}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Reload</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (nativeMode) {
      return (
        <div
          className="h-full w-full flex items-center justify-center text-xs"
          style={{ color: 'var(--text-muted)' }}
        >
          {tab.status === 'loading' ? `Loading ${getHostnameLabel(tab.url)}...` : null}
        </div>
      );
    }

    if (tab.status === 'loading') {
      return (
        <div className="h-full flex items-center justify-center p-8">
          <div className="w-full max-w-md space-y-3">
            <div
              className="flex items-center gap-2.5 text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span
                className="w-3.5 h-3.5 rounded-full border-2 border-t-transparent animate-spin shrink-0"
                style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
              />
              <span className="truncate">Loading {getHostnameLabel(tab.url)}...</span>
            </div>
            <div className="space-y-2 animate-pulse">
              <div
                className="h-4 w-2/3 rounded"
                style={{ backgroundColor: 'var(--border-strong)' }}
              />
              <div
                className="h-3 w-full rounded"
                style={{ backgroundColor: 'var(--border-subtle)' }}
              />
              <div
                className="h-3 w-5/6 rounded"
                style={{ backgroundColor: 'var(--border-subtle)' }}
              />
            </div>
          </div>
        </div>
      );
    }

    if (tab.browseData?.kind === 'youtube' && tab.browseData.youtubeData) {
      return (
        <YouTubeView
          data={tab.browseData.youtubeData}
          isMuted={tab.isMuted}
          onNavigateUrl={(url) => onNavigateUrl(tab.id, url, { pushHistory: true })}
        />
      );
    }

    if (tab.browseData?.kind === 'search' && tab.browseData.searchData) {
      return (
        <SearchResultsView
          data={tab.browseData.searchData}
          onSearch={(q) => {
            const webUrl = resolveAddressInput(q, settings.searchEngine);
            onNavigateUrl(tab.id, webUrl, { pushHistory: true });
          }}
          onOpenUrl={(url, newTab) =>
            newTab
              ? onOpenNewTab(tab.isPrivate, url)
              : onNavigateUrl(tab.id, url, { pushHistory: true })
          }
        />
      );
    }

    if (tab.readerMode && tab.browseData?.readerArticle) {
      return (
        <ReaderView
          article={tab.browseData.readerArticle}
          blockedCount={tab.browseData.shieldReport.blockedItems.length}
          onExitReader={() => onExitReader(tab.id)}
        />
      );
    }

    if (tab.browseData?.sanitizedHtml && tab.browseData.bridgeToken) {
      return (
        <SandboxedViewport
          title={tab.browseData.title}
          sanitizedHtml={tab.browseData.sanitizedHtml}
          bridgeToken={tab.browseData.bridgeToken}
          isMuted={tab.isMuted}
          onNavigateLink={(url, newTab) =>
            newTab
              ? onOpenNewTab(tab.isPrivate, url)
              : onNavigateUrl(tab.id, url, { pushHistory: true })
          }
          onDownloadLink={(url, fileName) => onDownloadLink(url, fileName, tab.isPrivate)}
          ref={sandboxRef}
          onFindStats={onFindStats}
          textFragment={tab.textFragment}
          onSelection={onSelection}
        />
      );
    }
  },
);

export const TabViewport: ForwardRefExoticComponent<
  TabViewportProps & RefAttributes<TabViewportHandle>
> = TabViewportInner;
