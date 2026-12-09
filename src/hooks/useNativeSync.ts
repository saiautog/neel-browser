import { useEffect } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import type {
  BrowserSettings,
  BrowserTab,
  DownloadItem,
  HistoryRecord,
  HttpsWarningState,
} from '../types/browser';
import { getHostnameLabel, isInternalUrl } from '../utils/browserHelpers';
import {
  listenNativeDownload,
  listenNativeHttpBlocked,
  listenNativeNav,
  listenNativeOpenTab,
  listenNativeTitle,
  listenNativeWindowResize,
  openDownloadedFile,
  type NativeViewportPane,
  setNativePrivacySettings,
  syncNativeViewport,
  type ViewportRect,
} from '../utils/tauriBridge';

interface UseNativeSyncParams {
  nativeMode: boolean;
  downloadsSupported: boolean;
  settings: BrowserSettings;
  activeTab: BrowserTab;
  splitTabs: [BrowserTab, BrowserTab] | null;
  splitRatio: number;
  overlaysBlockingNative: boolean;
  tabsRef: MutableRefObject<BrowserTab[]>;
  nativeNavGenerationRef: MutableRefObject<Record<string, number>>;
  pendingHttpsUpgradeRef: MutableRefObject<Record<string, HttpsWarningState | undefined>>;
  viewportRef: RefObject<HTMLElement | null>;
  leftPaneRef: RefObject<HTMLDivElement | null>;
  rightPaneRef: RefObject<HTMLDivElement | null>;
  isTabNativeRenderable: (tab: BrowserTab) => boolean;
  getPaneRectForTab: (tabId: string) => ViewportRect;
  getViewportRect: () => ViewportRect;
  updateTab: (tabId: string, updater: (tab: BrowserTab) => BrowserTab) => void;
  recordHistory: (url: string, title: string, isPrivate: boolean) => void;
  setHistory: Dispatch<SetStateAction<HistoryRecord[]>>;
  setDownloads: Dispatch<SetStateAction<DownloadItem[]>>;
  flashNotice: (message: string) => void;
  onOpenNewTab: (isPrivate?: boolean, initialUrl?: string, workspaceIdOverride?: string) => void;
  onNavigateBlockedHttp: (tabId: string, url: string) => void;
}

export function useNativeSync({
  nativeMode,
  downloadsSupported,
  settings,
  activeTab,
  splitTabs,
  splitRatio,
  overlaysBlockingNative,
  tabsRef,
  nativeNavGenerationRef,
  pendingHttpsUpgradeRef,
  viewportRef,
  leftPaneRef,
  rightPaneRef,
  isTabNativeRenderable,
  getPaneRectForTab,
  getViewportRect,
  updateTab,
  recordHistory,
  setHistory,
  setDownloads,
  flashNotice,
  onOpenNewTab,
  onNavigateBlockedHttp,
}: UseNativeSyncParams) {
  useEffect(() => {
    if (!nativeMode) return;
    void setNativePrivacySettings({
      shieldEnabled: settings.shieldEnabled,
      httpsOnly: settings.httpsOnly,
      cosmeticBlocking: settings.cosmeticBlocking,
      stripTrackingParams: settings.stripTrackingParams,
      lowBandwidth: settings.lowBandwidth,
      disabledHosts: settings.shieldDisabledHosts,
      blockDangerousDownloads: settings.blockDangerousDownloads,
      askWhereToSave: settings.askWhereToSave,
      proxyUrl: settings.proxyEnabled && settings.proxyUrl ? settings.proxyUrl : null,
      blockCanvasFingerprint: settings.privacy.blockCanvasFingerprint,
      blockAudioFingerprint: settings.privacy.blockAudioFingerprint,
      blockWebRtcLocalIp: settings.privacy.blockWebRTCLocalIP,
    });
  }, [
    nativeMode,
    settings.shieldEnabled,
    settings.httpsOnly,
    settings.cosmeticBlocking,
    settings.stripTrackingParams,
    settings.lowBandwidth,
    settings.shieldDisabledHosts,
    settings.blockDangerousDownloads,
    settings.askWhereToSave,
    settings.proxyEnabled,
    settings.proxyUrl,
    settings.privacy.blockCanvasFingerprint,
    settings.privacy.blockAudioFingerprint,
    settings.privacy.blockWebRTCLocalIP,
  ]);

  useEffect(() => {
    if (!nativeMode) return;
    let unlisten: (() => void) | undefined;
    void listenNativeNav((payload) => {
      if (
        typeof payload.generation === 'number' &&
        payload.generation < (nativeNavGenerationRef.current[payload.tabId] ?? 0)
      ) {
        return;
      }

      if (payload.phase === 'error') {
        const pendingUpgrade = pendingHttpsUpgradeRef.current[payload.tabId];
        delete pendingHttpsUpgradeRef.current[payload.tabId];
        if (pendingUpgrade) {
          updateTab(payload.tabId, (tab) => ({
            ...tab,
            status: 'https-warning',
            httpsWarning: pendingUpgrade,
            errorMessage: null,
            lastActiveAt: Date.now(),
          }));
          return;
        }
        updateTab(payload.tabId, (tab) => ({
          ...tab,
          status: 'error',
          errorMessage: 'The remote website could not be loaded securely.',
          lastActiveAt: Date.now(),
        }));
        return;
      }

      updateTab(payload.tabId, (tab) => {
        const nextTitle = payload.title || getHostnameLabel(payload.url) || tab.title;
        if (payload.phase === 'started') {
          return {
            ...tab,
            url: payload.url,
            title: nextTitle,
            status: 'loading',
            lastActiveAt: Date.now(),
          };
        }
        delete pendingHttpsUpgradeRef.current[payload.tabId];
        const currentEntry = tab.historyStack[tab.historyIndex];
        let nextStack = tab.historyStack;
        let nextIndex = tab.historyIndex;
        if (!currentEntry || currentEntry.url !== payload.url) {
          nextStack = [
            ...tab.historyStack.slice(0, tab.historyIndex + 1),
            { url: payload.url, title: nextTitle },
          ];
          nextIndex = nextStack.length - 1;
        }
        recordHistory(payload.url, nextTitle, tab.isPrivate);
        return {
          ...tab,
          url: payload.url,
          title: nextTitle,
          status: 'ready',
          historyStack: nextStack,
          historyIndex: nextIndex,
          lastActiveAt: Date.now(),
        };
      });
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      unlisten?.();
    };
  }, [nativeMode, nativeNavGenerationRef, pendingHttpsUpgradeRef, recordHistory, updateTab]);

  useEffect(() => {
    if (!nativeMode) return;
    let unlistenTitle: (() => void) | undefined;
    let unlistenDownload: (() => void) | undefined;

    void listenNativeTitle((payload) => {
      if (
        typeof payload.generation === 'number' &&
        payload.generation < (nativeNavGenerationRef.current[payload.tabId] ?? 0)
      ) {
        return;
      }
      const targetTab = tabsRef.current.find((t) => t.id === payload.tabId);
      updateTab(payload.tabId, (tab) => {
        const nextStack = [...tab.historyStack];
        if (nextStack[tab.historyIndex]) {
          nextStack[tab.historyIndex] = {
            ...nextStack[tab.historyIndex],
            title: payload.title,
          };
        }
        return {
          ...tab,
          title: payload.title,
          historyStack: nextStack,
        };
      });
      if (targetTab && !targetTab.isPrivate && !isInternalUrl(targetTab.url)) {
        const targetUrl = targetTab.url;
        setHistory((prev) =>
          prev.map((item) => (item.url === targetUrl ? { ...item, title: payload.title } : item)),
        );
      }
    }).then((fn) => {
      unlistenTitle = fn;
    });

    if (downloadsSupported) {
      void listenNativeDownload((payload) => {
        const downloadId =
          payload.id || `dl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const eventUrl = payload.url && /^https?:\/\//i.test(payload.url) ? payload.url : null;
        const isPrivate =
          typeof payload.isPrivate === 'boolean'
            ? payload.isPrivate
            : Boolean(tabsRef.current.find((tab) => tab.id === payload.tabId)?.isPrivate);
        // "resumed" is just an active download again.
        const status =
          payload.status === 'resumed'
            ? 'started'
            : payload.status === 'progress'
              ? 'started'
              : payload.status;

        setDownloads((prev) => {
          let existingIndex = prev.findIndex((item) => item.id === downloadId);
          if (existingIndex < 0 && eventUrl) {
            // Fall back to the URL so a "started" entry always transitions to
            // finished/failed even if the engine reports a different id/path.
            existingIndex = prev.findIndex(
              (item) => item.url === eventUrl && item.status === 'started',
            );
          }
          const existing = existingIndex >= 0 ? prev[existingIndex] : null;
          const next: DownloadItem = {
            id: downloadId,
            fileName: payload.fileName || existing?.fileName || 'download',
            status,
            path: payload.path ?? existing?.path ?? null,
            url: eventUrl ?? existing?.url ?? null,
            startedAt: payload.startedAt ?? existing?.startedAt ?? Date.now(),
            completedAt:
              status === 'finished' || status === 'failed' || status === 'cancelled'
                ? (payload.completedAt ?? existing?.completedAt ?? Date.now())
                : (existing?.completedAt ?? null),
            isPrivate,
            receivedBytes: payload.receivedBytes ?? existing?.receivedBytes ?? 0,
            totalBytes: payload.totalBytes ?? existing?.totalBytes ?? null,
            speedBytesPerSec: payload.speedBytesPerSec ?? existing?.speedBytesPerSec ?? null,
            danger: payload.danger ?? existing?.danger ?? null,
            mimeType: payload.mimeType ?? existing?.mimeType ?? null,
            awaitingPath: payload.awaitingPath ?? existing?.awaitingPath ?? false,
          };
          if (existing) {
            const updated = [...prev];
            updated[existingIndex] = next;
            return updated;
          }
          return [next, ...prev].slice(0, 200);
        });

        if (payload.status === 'started' && !payload.awaitingPath) {
          flashNotice(`Downloading ${payload.fileName}...`);
        } else if (payload.status === 'finished') {
          flashNotice(`Saved ${payload.fileName} to Downloads`);
          if (settings.autoOpenDownloads && payload.path) {
            void openDownloadedFile(payload.path).catch(() => {});
          }
        } else if (payload.status === 'failed') {
          flashNotice(`Download failed: ${payload.fileName}`);
        } else if (payload.status === 'cancelled') {
          flashNotice(`Download cancelled: ${payload.fileName}`);
        } else if (payload.status === 'blocked') {
          flashNotice(`Blocked for safety: ${payload.fileName}`);
        }
      }).then((fn) => {
        unlistenDownload = fn;
      });
    }

    return () => {
      unlistenTitle?.();
      unlistenDownload?.();
    };
  }, [
    downloadsSupported,
    flashNotice,
    nativeMode,
    nativeNavGenerationRef,
    setDownloads,
    setHistory,
    tabsRef,
    updateTab,
    settings.autoOpenDownloads,
  ]);

  useEffect(() => {
    if (!nativeMode) return;
    let unlistenOpenTab: (() => void) | undefined;
    let unlistenHttpBlocked: (() => void) | undefined;

    void listenNativeOpenTab((payload) => {
      if (
        typeof payload.generation === 'number' &&
        payload.generation < (nativeNavGenerationRef.current[payload.sourceTabId] ?? 0)
      ) {
        return;
      }
      const source = tabsRef.current.find((t) => t.id === payload.sourceTabId);
      onOpenNewTab(source?.isPrivate ?? false, payload.url, source?.workspaceId);
    }).then((fn) => {
      unlistenOpenTab = fn;
    });

    void listenNativeHttpBlocked((payload) => {
      if (
        typeof payload.generation === 'number' &&
        payload.generation < (nativeNavGenerationRef.current[payload.tabId] ?? 0)
      ) {
        return;
      }
      onNavigateBlockedHttp(payload.tabId, payload.url);
    }).then((fn) => {
      unlistenHttpBlocked = fn;
    });

    return () => {
      unlistenOpenTab?.();
      unlistenHttpBlocked?.();
    };
  }, [nativeMode, nativeNavGenerationRef, onNavigateBlockedHttp, onOpenNewTab, tabsRef]);

  useEffect(() => {
    if (!nativeMode) return;

    const pushSync = () => {
      const panes: NativeViewportPane[] = [];
      if (!overlaysBlockingNative) {
        if (splitTabs) {
          for (const paneTab of splitTabs) {
            if (isTabNativeRenderable(paneTab)) {
              panes.push({
                tabId: paneTab.id,
                rect: getPaneRectForTab(paneTab.id),
              });
            }
          }
        } else if (isTabNativeRenderable(activeTab)) {
          panes.push({
            tabId: activeTab.id,
            rect: getViewportRect(),
          });
        }
      }

      void syncNativeViewport({
        panes,
        visible: panes.length > 0,
      });
    };

    const rafId = window.requestAnimationFrame(pushSync);
    const observer = new ResizeObserver(pushSync);
    if (viewportRef.current) observer.observe(viewportRef.current);
    if (leftPaneRef.current) observer.observe(leftPaneRef.current);
    if (rightPaneRef.current) observer.observe(rightPaneRef.current);

    window.addEventListener('resize', pushSync);
    let unlistenWinResize: (() => void) | undefined;
    void listenNativeWindowResize(pushSync).then((fn) => {
      unlistenWinResize = fn;
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('resize', pushSync);
      unlistenWinResize?.();
    };
  }, [
    nativeMode,
    activeTab,
    splitTabs,
    splitRatio,
    settings.tabPosition,
    overlaysBlockingNative,
    isTabNativeRenderable,
    getPaneRectForTab,
    getViewportRect,
    viewportRef,
    leftPaneRef,
    rightPaneRef,
  ]);
}
