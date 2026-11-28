import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Flame, Volume2, VolumeX, X } from 'lucide-react';
import { BurnSessionModal } from './components/BurnSessionModal';
import { CommandBar } from './components/CommandBar';
import type { ActivePopover } from './components/CommandBar';
import { MemoryPopover } from './components/MemoryPopover';
import { ShieldPopover } from './components/ShieldPopover';
import { TabStrip } from './components/TabStrip';
import { TabViewport } from './components/TabViewport';
import { WorkspacePopover } from './components/WorkspacePopover';
import type {
  BookmarkItem,
  BrowseResponse,
  BrowserSettings,
  BrowserTab,
  BrowserWorkspace,
  HistoryRecord,
  HttpsWarningState,
  WorkspaceIconId,
} from './types/browser';
import {
  createBrowserTab,
  DEFAULT_SETTINGS,
  DEFAULT_WORKSPACE_ID,
  DEFAULT_WORKSPACES,
  getHostnameLabel,
  getInternalTitle,
  INTERNAL_ROUTES,
  isInternalUrl,
  resolveAddressInput,
  upgradeHttpUrlToHttps,
} from './utils/browserHelpers';
import {
  burnNativeSession,
  closeNativeTab,
  isNativeTauri,
  listenNativeDownload,
  listenNativeNav,
  listenNativeOpenTab,
  listenNativeTitle,
  listenNativeWindowResize,
  openNativeTab,
  reloadNativeTab,
  setNativePrivacySettings,
  setNativeTabMuted,
  setNativeTabZoom,
  sleepNativeTab,
  syncNativeViewport,
  wakeNativeTab,
  type NativeViewportPane,
  type ViewportRect,
} from './utils/tauriBridge';

const STORAGE_KEYS = {
  SETTINGS: 'neel.settings.v1',
  BOOKMARKS: 'neel.bookmarks.v1',
  HISTORY: 'neel.history.v1',
  WORKSPACES: 'neel.workspaces.v1',
};

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

function loadArrayStorage<T>(key: string, fallback: T[]): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function safeParseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      res.ok
        ? 'Received an unreadable response from the browser service.'
        : `Service unavailable (HTTP ${res.status}). Please try again.`,
    );
  }
}

export default function App() {
  const [workspaces, setWorkspaces] = useState<BrowserWorkspace[]>(() =>
    loadArrayStorage<BrowserWorkspace>(STORAGE_KEYS.WORKSPACES, DEFAULT_WORKSPACES),
  );
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(
    () => workspaces[0]?.id ?? DEFAULT_WORKSPACE_ID,
  );
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [
    createBrowserTab({ workspaceId: workspaces[0]?.id ?? DEFAULT_WORKSPACE_ID }),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [splitByWorkspace, setSplitByWorkspace] = useState<
    Record<string, [string, string] | null>
  >({});
  const [splitRatio, setSplitRatio] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const [activePopover, setActivePopover] = useState<ActivePopover>('none');

  const [settings, setSettings] = useState<BrowserSettings>(() =>
    loadJsonStorage<BrowserSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS),
  );
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    loadArrayStorage<BookmarkItem>(STORAGE_KEYS.BOOKMARKS, []),
  );
  const [history, setHistory] = useState<HistoryRecord[]>(() =>
    loadArrayStorage<HistoryRecord>(STORAGE_KEYS.HISTORY, []),
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [burnConfirmOpen, setBurnConfirmOpen] = useState(false);

  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const viewportRef = useRef<HTMLElement | null>(null);
  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const tabZoomRef = useRef<Record<string, number>>({});
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const workspaceLastTabRef = useRef<Record<string, string>>({});
  const noticeTimerRef = useRef<number | null>(null);
  const skipPersistRef = useRef({
    settings: false,
    bookmarks: false,
    history: false,
    workspaces: false,
  });
  const nativeMode = isNativeTauri();
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const nativeNavGenerationRef = useRef<Record<string, number>>({});

  const nextNativeGeneration = useCallback((tabId: string) => {
    const next = (nativeNavGenerationRef.current[tabId] ?? 0) + 1;
    nativeNavGenerationRef.current[tabId] = next;
    return next;
  }, []);

  const reloadNativeWithFreshGeneration = useCallback(
    (tabId: string) => reloadNativeTab(tabId, nextNativeGeneration(tabId)),
    [nextNativeGeneration],
  );

  const flashNotice = useCallback((message: string) => {
    setStatusNotice(message);
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setStatusNotice(null);
      noticeTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Persist user settings, bookmarks, history, and workspaces locally
  useEffect(() => {
    if (skipPersistRef.current.settings) {
      skipPersistRef.current.settings = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  useEffect(() => {
    if (skipPersistRef.current.bookmarks) {
      skipPersistRef.current.bookmarks = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify(bookmarks));
    } catch {
      // ignore
    }
  }, [bookmarks]);

  useEffect(() => {
    if (skipPersistRef.current.history) {
      skipPersistRef.current.history = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history.slice(0, 300)));
    } catch {
      // ignore
    }
  }, [history]);

  useEffect(() => {
    if (skipPersistRef.current.workspaces) {
      skipPersistRef.current.workspaces = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.WORKSPACES, JSON.stringify(workspaces));
    } catch {
      // ignore
    }
  }, [workspaces]);

  // Apply System / Light / Dark theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const dark =
        settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      root.classList.toggle('dark', dark);
    };

    applyTheme();
    if (settings.theme === 'system') {
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
    return undefined;
  }, [settings.theme]);

  // Sync privacy settings to native Tauri backend when running as desktop app
  useEffect(() => {
    if (!nativeMode) return;
    void setNativePrivacySettings({
      shieldEnabled: settings.shieldEnabled,
      httpsOnly: settings.httpsOnly,
      cosmeticBlocking: settings.cosmeticBlocking,
      stripTrackingParams: settings.stripTrackingParams,
      lowBandwidth: settings.lowBandwidth,
      disabledHosts: settings.shieldDisabledHosts,
    });
  }, [
    nativeMode,
    settings.shieldEnabled,
    settings.httpsOnly,
    settings.cosmeticBlocking,
    settings.stripTrackingParams,
    settings.lowBandwidth,
    settings.shieldDisabledHosts,
  ]);

  // Workspace derived state
  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0],
    [workspaces, activeWorkspaceId],
  );

  const workspaceTabs = useMemo(
    () => tabs.filter((t) => t.workspaceId === activeWorkspace.id),
    [tabs, activeWorkspace.id],
  );

  const workspaceTabCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ws of workspaces) counts[ws.id] = 0;
    for (const tab of tabs) {
      counts[tab.workspaceId] = (counts[tab.workspaceId] ?? 0) + 1;
    }
    return counts;
  }, [tabs, workspaces]);

  const activeTab = useMemo(() => {
    const match = workspaceTabs.find((t) => t.id === activeTabId);
    if (match) return match;
    return workspaceTabs[0] || tabs[0];
  }, [workspaceTabs, activeTabId, tabs]);

  // Active Split View pair for the current workspace (validated against current workspace tabs)
  const activeSplitPair = useMemo<[string, string] | null>(() => {
    const pair = splitByWorkspace[activeWorkspace.id];
    if (!pair) return null;
    const [leftId, rightId] = pair;
    if (leftId === rightId) return null;
    const hasLeft = workspaceTabs.some((t) => t.id === leftId);
    const hasRight = workspaceTabs.some((t) => t.id === rightId);
    if (!hasLeft || !hasRight) return null;
    return [leftId, rightId];
  }, [splitByWorkspace, activeWorkspace.id, workspaceTabs]);

  const splitTabs = useMemo<[BrowserTab, BrowserTab] | null>(() => {
    if (!activeSplitPair) return null;
    const left = workspaceTabs.find((t) => t.id === activeSplitPair[0]);
    const right = workspaceTabs.find((t) => t.id === activeSplitPair[1]);
    if (!left || !right) return null;
    return [left, right];
  }, [activeSplitPair, workspaceTabs]);

  const visibleTabIds = useMemo(() => {
    const set = new Set<string>([activeTab.id]);
    if (activeSplitPair) {
      set.add(activeSplitPair[0]);
      set.add(activeSplitPair[1]);
    }
    return set;
  }, [activeTab.id, activeSplitPair]);

  const updateTab = useCallback(
    (tabId: string, updater: (tab: BrowserTab) => BrowserTab) => {
      setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
    },
    [],
  );

  const getViewportRect = useCallback((): ViewportRect => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return {
      x: Math.round(rect?.left ?? 0),
      y: Math.round(rect?.top ?? 84),
      width: Math.max(320, Math.round(rect?.width ?? window.innerWidth)),
      height: Math.max(240, Math.round(rect?.height ?? window.innerHeight - 84)),
    };
  }, []);

  const getPaneRectForTab = useCallback(
    (tabId: string): ViewportRect => {
      if (splitTabs) {
        const paneEl =
          splitTabs[0].id === tabId
            ? leftPaneRef.current
            : splitTabs[1].id === tabId
              ? rightPaneRef.current
              : null;
        const paneRect = paneEl?.getBoundingClientRect();
        if (paneRect && paneRect.width > 40 && paneRect.height > 40) {
          return {
            x: Math.round(paneRect.left),
            y: Math.round(paneRect.top),
            width: Math.max(180, Math.round(paneRect.width)),
            height: Math.max(160, Math.round(paneRect.height)),
          };
        }
      }
      return getViewportRect();
    },
    [getViewportRect, splitTabs],
  );

  const recordHistory = useCallback((url: string, title: string, isPrivate: boolean) => {
    if (isPrivate || isInternalUrl(url)) return;
    setHistory((prev) => {
      const filtered = prev.filter((item) => item.url !== url);
      return [
        {
          id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: title || getHostnameLabel(url) || url,
          url,
          visitedAt: Date.now(),
        },
        ...filtered,
      ].slice(0, 300);
    });
  }, []);

  // Listen to native Tauri navigation events (`neel:native-nav`)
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
  }, [nativeMode, recordHistory, updateTab]);

  // Listen to native document.title updates and OS Downloads events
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
          prev.map((item) =>
            item.url === targetUrl ? { ...item, title: payload.title } : item,
          ),
        );
      }
    }).then((fn) => {
      unlistenTitle = fn;
    });

    void listenNativeDownload((payload) => {
      if (payload.status === 'started') {
        flashNotice(`Downloading ${payload.fileName}...`);
      } else if (payload.status === 'finished') {
        flashNotice(`Saved ${payload.fileName} to Downloads`);
      } else {
        flashNotice(`Download failed: ${payload.fileName}`);
      }
    }).then((fn) => {
      unlistenDownload = fn;
    });

    return () => {
      unlistenTitle?.();
      unlistenDownload?.();
    };
  }, [flashNotice, nativeMode, updateTab]);

  // Sync native child WebView visibility & geometry (supports single tab & dual-pane Split View)
  const isTabNativeRenderable = useCallback(
    (tab: BrowserTab) =>
      !isInternalUrl(tab.url) &&
      !tab.isSleeping &&
      !tab.readerMode &&
      tab.status !== 'error' &&
      tab.status !== 'https-warning',
    [],
  );

  const overlaysBlockingNative = activePopover !== 'none' || burnConfirmOpen;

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
  ]);

  // Auto Tab Sleep periodic checker (never sleeps currently visible split panes)
  useEffect(() => {
    if (settings.autoSleepMinutes <= 0) return;
    const thresholdMs = settings.autoSleepMinutes * 60 * 1000;

    const timer = window.setInterval(() => {
      const now = Date.now();
      setTabs((prev) =>
        prev.map((tab) => {
          if (
            visibleTabIds.has(tab.id) ||
            tab.isSleeping ||
            tab.isPinned ||
            isInternalUrl(tab.url)
          ) {
            return tab;
          }
          if (now - tab.lastActiveAt >= thresholdMs) {
            if (nativeMode) {
              void sleepNativeTab(tab.id);
            }
            return {
              ...tab,
              isSleeping: true,
              browseData: null,
              status: 'idle',
            };
          }
          return tab;
        }),
      );
    }, 5000);

    return () => window.clearInterval(timer);
  }, [settings.autoSleepMinutes, visibleTabIds, nativeMode]);

  const abortTabFetch = useCallback((tabId: string) => {
    const existing = abortMapRef.current.get(tabId);
    if (existing) {
      existing.abort();
      abortMapRef.current.delete(tabId);
    }
  }, []);

  const navigateTabToUrl = useCallback(
    async (
      tabId: string,
      targetUrl: string,
      options?: {
        pushHistory?: boolean;
        allowHttpFallback?: boolean;
        overrideSettings?: BrowserSettings;
        isPrivate?: boolean;
      },
    ) => {
      const pushHistory = options?.pushHistory ?? true;
      const allowHttpFallback = options?.allowHttpFallback ?? false;
      const effSettings = options?.overrideSettings ?? settings;

      abortTabFetch(tabId);
      setActivePopover('none');

      // Internal neel:// routes
      if (isInternalUrl(targetUrl)) {
        const normalized = targetUrl.toLowerCase();
        const title = getInternalTitle(normalized);
        if (nativeMode) {
          nextNativeGeneration(tabId);
          void closeNativeTab(tabId);
        }
        updateTab(tabId, (tab) => {
          const nextStack = pushHistory
            ? [...tab.historyStack.slice(0, tab.historyIndex + 1), { url: normalized, title }]
            : tab.historyStack;
          const nextIdx = pushHistory ? nextStack.length - 1 : tab.historyIndex;
          return {
            ...tab,
            url: normalized,
            title,
            isSleeping: false,
            readerMode: false,
            status: 'idle',
            browseData: null,
            httpsWarning: null,
            errorMessage: null,
            historyStack: nextStack,
            historyIndex: nextIdx,
            lastActiveAt: Date.now(),
          };
        });
        return;
      }

      // Native Tauri child WebView path (works in both single-tab and Split View)
      if (nativeMode) {
        const targetTab = tabs.find((t) => t.id === tabId);
        const privateFlag = options?.isPrivate ?? targetTab?.isPrivate ?? false;
        const upgradedUrl =
          effSettings.httpsOnly && !allowHttpFallback
            ? upgradeHttpUrlToHttps(targetUrl)
            : targetUrl;
        const generation = nextNativeGeneration(tabId);

        updateTab(tabId, (tab) => {
          const title = getHostnameLabel(upgradedUrl) || upgradedUrl;
          const nextStack = pushHistory
            ? [...tab.historyStack.slice(0, tab.historyIndex + 1), { url: upgradedUrl, title }]
            : tab.historyStack;
          return {
            ...tab,
            url: upgradedUrl,
            title,
            isSleeping: false,
            readerMode: false,
            status: 'loading',
            httpsWarning: null,
            errorMessage: null,
            historyStack: nextStack,
            historyIndex: pushHistory ? nextStack.length - 1 : tab.historyIndex,
            lastActiveAt: Date.now(),
          };
        });

        try {
          await openNativeTab({
            tabId,
            url: upgradedUrl,
            rect: getPaneRectForTab(tabId),
            privateMode: privateFlag,
            muted: targetTab?.isMuted ?? false,
            generation,
          });
          return;
        } catch (error) {
          if ((nativeNavGenerationRef.current[tabId] ?? 0) !== generation) return;
          const message =
            error instanceof Error ? error.message : 'The site could not be opened.';
          updateTab(tabId, (tab) => ({
            ...tab,
            status: 'error',
            errorMessage: message,
          }));
        }
        return;
      }

      // Web Preview path via SSRF-safe /api/browse proxy
      const controller = new AbortController();
      abortMapRef.current.set(tabId, controller);

      const host = getHostnameLabel(targetUrl);
      const shieldActiveForSite =
        effSettings.shieldEnabled && !effSettings.shieldDisabledHosts.includes(host);

      const existingTab = tabs.find((t) => t.id === tabId);
      const privateTabFlag = options?.isPrivate ?? existingTab?.isPrivate ?? false;
      updateTab(tabId, (tab) => {
        const title = host || targetUrl;
        const nextStack = pushHistory
          ? [...tab.historyStack.slice(0, tab.historyIndex + 1), { url: targetUrl, title }]
          : tab.historyStack;
        return {
          ...tab,
          url: targetUrl,
          title,
          isSleeping: false,
          readerMode: false,
          status: 'loading',
          httpsWarning: null,
          errorMessage: null,
          historyStack: nextStack,
          historyIndex: pushHistory ? nextStack.length - 1 : tab.historyIndex,
          lastActiveAt: Date.now(),
        };
      });

      const params = new URLSearchParams({
        url: targetUrl,
        shield: shieldActiveForSite ? '1' : '0',
        cosmetic: effSettings.cosmeticBlocking ? '1' : '0',
        stripParams: effSettings.stripTrackingParams ? '1' : '0',
        httpsOnly: effSettings.httpsOnly ? '1' : '0',
        lowBandwidth: effSettings.lowBandwidth ? '1' : '0',
        allowHttpFallback: allowHttpFallback ? '1' : '0',
      });

      try {
        const res = await fetch(`/api/browse?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await safeParseJson<
          BrowseResponse & {
            error?: string;
            httpsUpgradeFailed?: boolean;
            originalHttpUrl?: string;
            attemptedHttpsUrl?: string;
          }
        >(res);

        if (controller.signal.aborted) return;

        if (res.status === 426 && data.httpsUpgradeFailed) {
          const warning: HttpsWarningState = {
            originalHttpUrl: data.originalHttpUrl || targetUrl,
            attemptedHttpsUrl: data.attemptedHttpsUrl || targetUrl,
            reason:
              data.error ||
              'This website does not support a secure encrypted HTTPS connection.',
          };
          updateTab(tabId, (tab) => ({
            ...tab,
            status: 'https-warning',
            httpsWarning: warning,
            errorMessage: null,
            lastActiveAt: Date.now(),
          }));
          return;
        }

        if (!res.ok) {
          throw new Error(data.error || `Unable to load page (${res.status})`);
        }

        updateTab(tabId, (tab) => {
          const stack = [...tab.historyStack];
          if (stack[tab.historyIndex]) {
            stack[tab.historyIndex] = { url: data.url, title: data.title };
          }
          return {
            ...tab,
            url: data.url,
            title: data.title,
            status: 'ready',
            browseData: data,
            httpsWarning: null,
            errorMessage: null,
            historyStack: stack,
            lastActiveAt: Date.now(),
          };
        });

        recordHistory(data.url, data.title, privateTabFlag);
      } catch (err) {
        if (controller.signal.aborted) return;
        updateTab(tabId, (tab) => ({
          ...tab,
          status: 'error',
          errorMessage:
            err instanceof Error ? err.message : 'Unable to reach remote website.',
          lastActiveAt: Date.now(),
        }));
      } finally {
        if (abortMapRef.current.get(tabId) === controller) {
          abortMapRef.current.delete(tabId);
        }
      }
    },
    [
      abortTabFetch,
      getPaneRectForTab,
      nativeMode,
      nextNativeGeneration,
      recordHistory,
      settings,
      tabs,
      updateTab,
    ],
  );

  const handleNavigateInputForTab = useCallback(
    (tabId: string, rawInput: string) => {
      const targetUrl = resolveAddressInput(rawInput, settings.searchEngine);
      void navigateTabToUrl(tabId, targetUrl, { pushHistory: true });
    },
    [navigateTabToUrl, settings.searchEngine],
  );

  // Tab lifecycle (workspace-scoped)
  const handleNewTab = useCallback(
    (isPrivate = false, initialUrl?: string, workspaceIdOverride?: string) => {
      const targetWsId = workspaceIdOverride || activeWorkspace.id;
      const fresh = createBrowserTab({
        url: initialUrl,
        isPrivate,
        workspaceId: targetWsId,
      });
      setTabs((prev) => [...prev, fresh]);
      if (targetWsId === activeWorkspace.id) {
        setActiveTabId(fresh.id);
        setSplitByWorkspace((prev) => ({ ...prev, [targetWsId]: null }));
      }
      if (initialUrl && !isInternalUrl(initialUrl)) {
        void navigateTabToUrl(fresh.id, initialUrl, { pushHistory: false, isPrivate });
      }
    },
    [activeWorkspace.id, navigateTabToUrl],
  );

  // Route target="_blank" / window.open() links from native WebViews into a new Neel tab
  useEffect(() => {
    if (!nativeMode) return;
    let unlisten: (() => void) | undefined;
    void listenNativeOpenTab((payload) => {
      if (
        typeof payload.generation === 'number' &&
        payload.generation < (nativeNavGenerationRef.current[payload.sourceTabId] ?? 0)
      ) {
        return;
      }
      const source = tabsRef.current.find((t) => t.id === payload.sourceTabId);
      handleNewTab(source?.isPrivate ?? false, payload.url, source?.workspaceId);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [handleNewTab, nativeMode]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      abortTabFetch(tabId);
      delete tabZoomRef.current[tabId];
      if (nativeMode) {
        void closeNativeTab(tabId);
      }

      const closingTab = tabs.find((t) => t.id === tabId);
      const wsId = closingTab?.workspaceId || activeWorkspace.id;

      // Clear Split View if this tab was part of it
      setSplitByWorkspace((prev) => {
        const pair = prev[wsId];
        if (!pair || !pair.includes(tabId)) return prev;
        return { ...prev, [wsId]: null };
      });

      setTabs((prev) => {
        const sameWsTabs = prev.filter((t) => t.workspaceId === wsId);
        if (sameWsTabs.length <= 1) {
          const fresh = createBrowserTab({ workspaceId: wsId });
          if (wsId === activeWorkspace.id) {
            setActiveTabId(fresh.id);
          }
          return [...prev.filter((t) => t.id !== tabId), fresh];
        }

        const wsIdx = sameWsTabs.findIndex((t) => t.id === tabId);
        const remainingWsTabs = sameWsTabs.filter((t) => t.id !== tabId);
        if (tabId === activeTabId && wsId === activeWorkspace.id) {
          const next = remainingWsTabs[Math.max(0, wsIdx - 1)] || remainingWsTabs[0];
          setActiveTabId(next.id);
        }
        return prev.filter((t) => t.id !== tabId);
      });
    },
    [abortTabFetch, activeTabId, activeWorkspace.id, nativeMode, tabs],
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      setActiveTabId(tabId);
      setActivePopover('none');
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, lastActiveAt: Date.now() } : t)),
      );
      // If user clicks a tab outside the current Split View pair, leave Split View cleanly
      if (activeSplitPair && !activeSplitPair.includes(tabId)) {
        setSplitByWorkspace((prev) => ({ ...prev, [activeWorkspace.id]: null }));
      }
    },
    [activeSplitPair, activeWorkspace.id],
  );

  // Tab Muting (synced to native WebView audio & Web Audio API)
  const handleToggleMuteTab = useCallback(
    (tabId?: string) => {
      const targetId = tabId || activeTab.id;
      const target = tabs.find((t) => t.id === targetId);
      if (!target) return;
      const nextMuted = !target.isMuted;
      updateTab(targetId, (t) => ({ ...t, isMuted: nextMuted }));
      if (nativeMode) {
        void setNativeTabMuted(targetId, nextMuted);
      }
      flashNotice(nextMuted ? `Muted "${target.title}"` : `Unmuted "${target.title}"`);
    },
    [activeTab.id, flashNotice, nativeMode, tabs, updateTab],
  );

  // Split View controls
  const handleToggleSplitView = useCallback(() => {
    setActivePopover('none');
    if (activeSplitPair) {
      setSplitByWorkspace((prev) => ({ ...prev, [activeWorkspace.id]: null }));
      return;
    }

    const otherTab = workspaceTabs.find((t) => t.id !== activeTab.id);
    if (otherTab) {
      setSplitByWorkspace((prev) => ({
        ...prev,
        [activeWorkspace.id]: [activeTab.id, otherTab.id],
      }));
      return;
    }

    // Create a fresh right-pane New Tab when workspace only has 1 tab
    const freshRight = createBrowserTab({ workspaceId: activeWorkspace.id });
    setTabs((prev) => [...prev, freshRight]);
    setSplitByWorkspace((prev) => ({
      ...prev,
      [activeWorkspace.id]: [activeTab.id, freshRight.id],
    }));
    setActiveTabId(freshRight.id);
  }, [activeSplitPair, activeTab.id, activeWorkspace.id, workspaceTabs]);

  const handleOpenTabInSplit = useCallback(
    (tabId: string) => {
      if (activeSplitPair?.includes(tabId)) {
        setSplitByWorkspace((prev) => ({ ...prev, [activeWorkspace.id]: null }));
        return;
      }
      if (tabId === activeTab.id) {
        handleToggleSplitView();
        return;
      }
      setSplitByWorkspace((prev) => ({
        ...prev,
        [activeWorkspace.id]: [activeTab.id, tabId],
      }));
      setActiveTabId(tabId);
    },
    [activeSplitPair, activeTab.id, activeWorkspace.id, handleToggleSplitView],
  );

  const handleSwapSplitPanes = useCallback(() => {
    if (!activeSplitPair) return;
    setSplitByWorkspace((prev) => ({
      ...prev,
      [activeWorkspace.id]: [activeSplitPair[1], activeSplitPair[0]],
    }));
  }, [activeSplitPair, activeWorkspace.id]);

  const handleCloseSplitPane = useCallback(
    (closingPaneTabId: string) => {
      if (!activeSplitPair) return;
      const survivingId =
        activeSplitPair[0] === closingPaneTabId ? activeSplitPair[1] : activeSplitPair[0];
      setSplitByWorkspace((prev) => ({ ...prev, [activeWorkspace.id]: null }));
      setActiveTabId(survivingId);
    },
    [activeSplitPair, activeWorkspace.id],
  );

  const handleStartSplitDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingSplit(true);
    const onMove = (moveEvent: PointerEvent) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const rawPct = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.min(75, Math.max(25, rawPct));
      setSplitRatio(Math.round(clamped * 10) / 10);
    };
    const onUp = () => {
      setIsDraggingSplit(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  // Workspace controls
  const handleSelectWorkspace = useCallback(
    (nextWorkspaceId: string) => {
      if (nextWorkspaceId === activeWorkspace.id) return;
      workspaceLastTabRef.current[activeWorkspace.id] = activeTab.id;
      setActiveWorkspaceId(nextWorkspaceId);
      setActivePopover('none');

      const existing = tabs.filter((t) => t.workspaceId === nextWorkspaceId);
      if (existing.length === 0) {
        const fresh = createBrowserTab({ workspaceId: nextWorkspaceId });
        setTabs((prev) => [...prev, fresh]);
        setActiveTabId(fresh.id);
        return;
      }
      const remembered = workspaceLastTabRef.current[nextWorkspaceId];
      const nextActive = existing.find((t) => t.id === remembered) || existing[0];
      setActiveTabId(nextActive.id);
    },
    [activeTab.id, activeWorkspace.id, tabs],
  );

  const handleCreateWorkspace = useCallback(
    (name: string, icon: WorkspaceIconId) => {
      const id = `ws-${Date.now()}`;
      const newWs: BrowserWorkspace = { id, name, icon };
      const freshTab = createBrowserTab({ workspaceId: id });
      workspaceLastTabRef.current[activeWorkspace.id] = activeTab.id;
      setWorkspaces((prev) => [...prev, newWs]);
      setTabs((prev) => [...prev, freshTab]);
      setActiveWorkspaceId(id);
      setActiveTabId(freshTab.id);
      flashNotice(`Workspace "${name}" created`);
    },
    [activeTab.id, activeWorkspace.id, flashNotice],
  );

  const handleDeleteWorkspace = useCallback(
    (workspaceId: string) => {
      if (workspaces.length <= 1) return;
      const remainingWorkspaces = workspaces.filter((w) => w.id !== workspaceId);
      const fallbackWs = remainingWorkspaces[0];

      setWorkspaces(remainingWorkspaces);
      setSplitByWorkspace((prev) => {
        const next = { ...prev };
        delete next[workspaceId];
        return next;
      });

      setTabs((prev) => {
        // Keep non-empty tabs by moving them to fallback workspace; discard empty New Tabs
        const migrated = prev
          .filter(
            (t) => !(t.workspaceId === workspaceId && t.url === INTERNAL_ROUTES.NEWTAB),
          )
          .map((t) => (t.workspaceId === workspaceId ? { ...t, workspaceId: fallbackWs.id } : t));

        const fallbackTabs = migrated.filter((t) => t.workspaceId === fallbackWs.id);
        if (fallbackTabs.length === 0) {
          const fresh = createBrowserTab({ workspaceId: fallbackWs.id });
          if (activeWorkspace.id === workspaceId) {
            setActiveWorkspaceId(fallbackWs.id);
            setActiveTabId(fresh.id);
          }
          return [...migrated, fresh];
        }

        if (activeWorkspace.id === workspaceId) {
          setActiveWorkspaceId(fallbackWs.id);
          setActiveTabId(fallbackTabs[0].id);
        }
        return migrated;
      });
    },
    [activeWorkspace.id, workspaces],
  );

  const handleMoveTabToWorkspace = useCallback(
    (tabId: string, targetWorkspaceId: string) => {
      const targetWs = workspaces.find((w) => w.id === targetWorkspaceId);
      const movingTab = tabs.find((t) => t.id === tabId);
      if (!targetWs || !movingTab || movingTab.workspaceId === targetWorkspaceId) return;

      const sourceWsId = movingTab.workspaceId;
      setSplitByWorkspace((prev) => {
        const pair = prev[sourceWsId];
        if (!pair || !pair.includes(tabId)) return prev;
        return { ...prev, [sourceWsId]: null };
      });

      setTabs((prev) => {
        const updated = prev.map((t) =>
          t.id === tabId ? { ...t, workspaceId: targetWorkspaceId } : t,
        );
        const remainingSource = updated.filter((t) => t.workspaceId === sourceWsId);
        if (remainingSource.length === 0) {
          const fresh = createBrowserTab({ workspaceId: sourceWsId });
          if (sourceWsId === activeWorkspace.id) {
            setActiveTabId(fresh.id);
          }
          return [...updated, fresh];
        }
        if (tabId === activeTabId && sourceWsId === activeWorkspace.id) {
          setActiveTabId(remainingSource[0].id);
        }
        return updated;
      });

      workspaceLastTabRef.current[targetWorkspaceId] = tabId;
      flashNotice(`Moved tab to ${targetWs.name}`);
    },
    [activeTabId, activeWorkspace.id, flashNotice, tabs, workspaces],
  );

  const handleSleepTab = useCallback(
    (tabId: string) => {
      if (visibleTabIds.has(tabId)) return;
      abortTabFetch(tabId);
      if (nativeMode) {
        void sleepNativeTab(tabId);
      }
      updateTab(tabId, (tab) => ({
        ...tab,
        isSleeping: true,
        browseData: null,
        readerMode: false,
        status: 'idle',
      }));
    },
    [abortTabFetch, nativeMode, updateTab, visibleTabIds],
  );

  const handleWakeTab = useCallback(
    (tabId: string) => {
      const target = tabs.find((t) => t.id === tabId);
      if (!target) return;
      updateTab(tabId, (tab) => ({
        ...tab,
        isSleeping: false,
        lastActiveAt: Date.now(),
      }));
      if (!isInternalUrl(target.url)) {
        if (nativeMode) {
          void wakeNativeTab({
            tabId,
            url: target.url,
            rect: getPaneRectForTab(tabId),
            privateMode: target.isPrivate,
            muted: target.isMuted,
            generation: nextNativeGeneration(tabId),
          });
        } else {
          void navigateTabToUrl(tabId, target.url, { pushHistory: false });
        }
      }
    },
    [getPaneRectForTab, nativeMode, navigateTabToUrl, nextNativeGeneration, tabs, updateTab],
  );

  const handleSleepAllInactive = useCallback(() => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (
          visibleTabIds.has(tab.id) ||
          tab.isSleeping ||
          tab.isPinned ||
          isInternalUrl(tab.url)
        ) {
          return tab;
        }
        abortTabFetch(tab.id);
        if (nativeMode) {
          void sleepNativeTab(tab.id);
        }
        return {
          ...tab,
          isSleeping: true,
          browseData: null,
          readerMode: false,
          status: 'idle',
        };
      }),
    );
  }, [abortTabFetch, nativeMode, visibleTabIds]);

  const handleHistoryStepForTab = useCallback(
    (tabId: string, direction: -1 | 1) => {
      const target = tabs.find((t) => t.id === tabId);
      if (!target) return;
      const nextIdx = target.historyIndex + direction;
      if (nextIdx < 0 || nextIdx >= target.historyStack.length) return;
      const entry = target.historyStack[nextIdx];

      updateTab(target.id, (tab) => ({
        ...tab,
        historyIndex: nextIdx,
      }));
      void navigateTabToUrl(target.id, entry.url, { pushHistory: false });
    },
    [navigateTabToUrl, tabs, updateTab],
  );

  const handleReloadForTab = useCallback(
    (tabId: string) => {
      const target = tabs.find((t) => t.id === tabId);
      if (!target) return;
      if (isInternalUrl(target.url)) return;
      if (nativeMode) {
        void reloadNativeWithFreshGeneration(target.id);
        return;
      }
      void navigateTabToUrl(target.id, target.url, { pushHistory: false });
    },
    [nativeMode, navigateTabToUrl, reloadNativeWithFreshGeneration, tabs],
  );

  const handleBurnSession = useCallback(async () => {
    for (const controller of abortMapRef.current.values()) {
      controller.abort();
    }
    abortMapRef.current.clear();

    let burnWarning: string | null = null;
    if (nativeMode) {
      try {
        await burnNativeSession();
      } catch (error) {
        burnWarning = error instanceof Error ? error.message : String(error);
      }
    }

    skipPersistRef.current = {
      settings: true,
      bookmarks: true,
      history: true,
      workspaces: true,
    };

    try {
      window.localStorage.removeItem(STORAGE_KEYS.SETTINGS);
      window.localStorage.removeItem(STORAGE_KEYS.BOOKMARKS);
      window.localStorage.removeItem(STORAGE_KEYS.HISTORY);
      window.localStorage.removeItem(STORAGE_KEYS.WORKSPACES);
      window.sessionStorage.clear();
      if ('caches' in window) {
        void window.caches
          .keys()
          .then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))))
          .catch(() => {});
      }
    } catch {
      // ignore storage errors
    }

    const freshTab = createBrowserTab({ workspaceId: DEFAULT_WORKSPACE_ID });
    workspaceLastTabRef.current = {};
    tabZoomRef.current = {};
    setWorkspaces(DEFAULT_WORKSPACES.map((workspace) => ({ ...workspace })));
    setActiveWorkspaceId(DEFAULT_WORKSPACE_ID);
    setSplitByWorkspace({});
    setSplitRatio(50);
    setSettings({ ...DEFAULT_SETTINGS, shieldDisabledHosts: [] });
    setBookmarks([]);
    setHistory([]);
    setTabs([freshTab]);
    setActiveTabId(freshTab.id);
    setActivePopover('none');
    setBurnConfirmOpen(false);
    flashNotice(
      burnWarning
        ? `Session burned with warnings · ${burnWarning}`
        : 'Session burned · All tabs, workspaces, history, bookmarks, and settings reset',
    );
  }, [flashNotice, nativeMode]);

  const handleRequestBurnSession = useCallback(() => {
    setActivePopover('none');
    setBurnConfirmOpen(true);
  }, []);

  const handleToggleLowBandwidth = useCallback(() => {
    const nextLowBandwidth = !settings.lowBandwidth;
    const nextSettings: BrowserSettings = {
      ...settings,
      lowBandwidth: nextLowBandwidth,
    };
    setSettings(nextSettings);
    flashNotice(
      nextLowBandwidth ? 'Low-Bandwidth text-only mode enabled' : 'Standard media mode restored',
    );

    if (!isInternalUrl(activeTab.url)) {
      if (nativeMode) {
        void setNativePrivacySettings({
          shieldEnabled: nextSettings.shieldEnabled,
          httpsOnly: nextSettings.httpsOnly,
          cosmeticBlocking: nextSettings.cosmeticBlocking,
          stripTrackingParams: nextSettings.stripTrackingParams,
          lowBandwidth: nextSettings.lowBandwidth,
          disabledHosts: nextSettings.shieldDisabledHosts,
        }).then(() => reloadNativeWithFreshGeneration(activeTab.id));
      } else {
        void navigateTabToUrl(activeTab.id, activeTab.url, {
          pushHistory: false,
          overrideSettings: nextSettings,
        });
      }
    }
  }, [
    activeTab.id,
    activeTab.url,
    flashNotice,
    nativeMode,
    navigateTabToUrl,
    reloadNativeWithFreshGeneration,
    settings,
  ]);

  const handleAdjustNativeZoom = useCallback(
    (delta: number | 'reset') => {
      if (!nativeMode || isInternalUrl(activeTab.url)) return;
      const current = tabZoomRef.current[activeTab.id] ?? 1.0;
      const next =
        delta === 'reset'
          ? 1.0
          : Math.min(2.5, Math.max(0.5, Math.round((current + delta) * 10) / 10));
      tabZoomRef.current[activeTab.id] = next;
      void setNativeTabZoom(activeTab.id, next);
      flashNotice(
        delta === 'reset' ? 'Zoom reset to 100%' : `Zoom ${Math.round(next * 100)}%`,
      );
    },
    [activeTab.id, activeTab.url, flashNotice, nativeMode],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      if (mod && (e.key.toLowerCase() === 'k' || (nativeMode && e.key.toLowerCase() === 'l'))) {
        e.preventDefault();
        setActivePopover('none');
        addressInputRef.current?.focus();
        addressInputRef.current?.select();
        return;
      }

      // Standard desktop browser shortcuts when running as installed native app
      if (nativeMode && mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 't') {
          e.preventDefault();
          handleNewTab(false);
          return;
        }
        if (lower === 'n' && e.shiftKey) {
          e.preventDefault();
          handleNewTab(true);
          return;
        }
        if (lower === 'w') {
          e.preventDefault();
          if (!activeTab.isPinned) handleCloseTab(activeTab.id);
          return;
        }
        if (lower === 'r') {
          e.preventDefault();
          handleReloadForTab(activeTab.id);
          return;
        }
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          handleAdjustNativeZoom(0.1);
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          handleAdjustNativeZoom(-0.1);
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          handleAdjustNativeZoom('reset');
          return;
        }
      }

      if (nativeMode && e.key === 'F5') {
        e.preventDefault();
        handleReloadForTab(activeTab.id);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 't') {
          e.preventDefault();
          handleNewTab(false);
          return;
        }
        if (key === 'w') {
          e.preventDefault();
          if (!activeTab.isPinned) {
            handleCloseTab(activeTab.id);
          }
          return;
        }
        if (key === 'b') {
          e.preventDefault();
          handleRequestBurnSession();
          return;
        }
        if (key === 'm') {
          e.preventDefault();
          handleToggleMuteTab(activeTab.id);
          return;
        }
        if (key === 's') {
          e.preventDefault();
          handleToggleSplitView();
          return;
        }
        if (/^[1-9]$/.test(key)) {
          const idx = Number(key) - 1;
          if (workspaces[idx]) {
            e.preventDefault();
            handleSelectWorkspace(workspaces[idx].id);
          }
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleHistoryStepForTab(activeTab.id, -1);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleHistoryStepForTab(activeTab.id, 1);
          return;
        }
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          Boolean((e.target as HTMLElement | null)?.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          setActivePopover('none');
          addressInputRef.current?.focus();
          addressInputRef.current?.select();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (burnConfirmOpen) {
          setBurnConfirmOpen(false);
        } else if (activePopover !== 'none') {
          setActivePopover('none');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePopover,
    activeTab.id,
    activeTab.isPinned,
    burnConfirmOpen,
    handleAdjustNativeZoom,
    handleCloseTab,
    handleHistoryStepForTab,
    handleNewTab,
    handleReloadForTab,
    handleRequestBurnSession,
    handleSelectWorkspace,
    handleToggleMuteTab,
    handleToggleSplitView,
    nativeMode,
    workspaces,
  ]);

  const handleUpdateSettings = useCallback((patch: Partial<BrowserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleSiteShieldOverride = useCallback(
    (hostname: string) => {
      const exists = settings.shieldDisabledHosts.includes(hostname);
      const nextDisabled = exists
        ? settings.shieldDisabledHosts.filter((h) => h !== hostname)
        : [...settings.shieldDisabledHosts, hostname];
      const nextSettings: BrowserSettings = {
        ...settings,
        shieldDisabledHosts: nextDisabled,
      };
      setSettings(nextSettings);

      if (!isInternalUrl(activeTab.url)) {
        if (nativeMode) {
          void setNativePrivacySettings({
            shieldEnabled: nextSettings.shieldEnabled,
            httpsOnly: nextSettings.httpsOnly,
            cosmeticBlocking: nextSettings.cosmeticBlocking,
            stripTrackingParams: nextSettings.stripTrackingParams,
            lowBandwidth: nextSettings.lowBandwidth,
            disabledHosts: nextSettings.shieldDisabledHosts,
          }).then(() => reloadNativeWithFreshGeneration(activeTab.id));
        } else {
          void navigateTabToUrl(activeTab.id, activeTab.url, {
            pushHistory: false,
            overrideSettings: nextSettings,
          });
        }
      }
    },
    [
      activeTab.id,
      activeTab.url,
      nativeMode,
      navigateTabToUrl,
      reloadNativeWithFreshGeneration,
      settings,
    ],
  );

  const isCurrentBookmarked = useMemo(
    () => !isInternalUrl(activeTab.url) && bookmarks.some((b) => b.url === activeTab.url),
    [activeTab.url, bookmarks],
  );

  const handleToggleBookmark = useCallback(() => {
    if (isInternalUrl(activeTab.url)) return;
    if (isCurrentBookmarked) {
      setBookmarks((prev) => prev.filter((b) => b.url !== activeTab.url));
    } else {
      setBookmarks((prev) => [
        {
          id: `bm-${Date.now()}`,
          title: activeTab.title || getHostnameLabel(activeTab.url) || activeTab.url,
          url: activeTab.url,
          createdAt: Date.now(),
        },
        ...prev,
      ]);
    }
  }, [activeTab.title, activeTab.url, isCurrentBookmarked]);

  const currentHost = getHostnameLabel(activeTab.url);
  const isSiteShieldDisabled = Boolean(
    currentHost && settings.shieldDisabledHosts.includes(currentHost),
  );

  const renderViewport = (tab: BrowserTab) => (
    <TabViewport
      tab={tab}
      settings={settings}
      bookmarks={bookmarks}
      history={history}
      nativeMode={nativeMode}
      onUpdateSettings={handleUpdateSettings}
      onChangeSearchEngine={(searchEngine) => handleUpdateSettings({ searchEngine })}
      onNavigateInput={handleNavigateInputForTab}
      onNavigateUrl={(tabId, url, opts) => void navigateTabToUrl(tabId, url, opts)}
      onOpenNewTab={(isPrivate, url) => handleNewTab(isPrivate, url)}
      onWakeTab={handleWakeTab}
      onReloadTab={handleReloadForTab}
      onHistoryBack={(tabId) => handleHistoryStepForTab(tabId, -1)}
      onExitReader={(tabId) => updateTab(tabId, (t) => ({ ...t, readerMode: false }))}
      onAddBookmark={(title, url) =>
        setBookmarks((prev) => [
          { id: `bm-${Date.now()}`, title, url, createdAt: Date.now() },
          ...prev,
        ])
      }
      onDeleteBookmark={(id) => setBookmarks((prev) => prev.filter((b) => b.id !== id))}
      onDeleteHistory={(id) => setHistory((prev) => prev.filter((h) => h.id !== id))}
      onClearHistory={() => setHistory([])}
    />
  );

  const tabPosition = settings.tabPosition || 'top';

  const tabStripBlock = (
    <div
      className={`relative shrink-0 ${
        tabPosition === 'left' || tabPosition === 'right' ? 'h-full' : ''
      }`}
    >
      <TabStrip
        position={tabPosition}
        tabs={workspaceTabs}
        activeTabId={activeTab.id}
        splitTabIds={activeSplitPair}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        workspacePopoverOpen={activePopover === 'workspace'}
        onToggleWorkspacePopover={() =>
          setActivePopover(activePopover === 'workspace' ? 'none' : 'workspace')
        }
        onSelectTab={handleSelectTab}
        onCloseTab={handleCloseTab}
        onToggleMuteTab={handleToggleMuteTab}
        onTogglePinTab={(tabId) =>
          updateTab(tabId, (t) => ({ ...t, isPinned: !t.isPinned }))
        }
        onSleepTab={handleSleepTab}
        onWakeTab={handleWakeTab}
        onOpenTabInSplit={handleOpenTabInSplit}
        onMoveTabToWorkspace={handleMoveTabToWorkspace}
        onNewTab={() => handleNewTab(false)}
        nativeMode={nativeMode}
      />

      {activePopover === 'workspace' && (
        <WorkspacePopover
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspace.id}
          tabCounts={workspaceTabCounts}
          tabPosition={tabPosition}
          onSelectWorkspace={handleSelectWorkspace}
          onCreateWorkspace={handleCreateWorkspace}
          onDeleteWorkspace={handleDeleteWorkspace}
          onClose={() => setActivePopover('none')}
        />
      )}
    </div>
  );

  const mainViewport = (
    <main
      ref={viewportRef}
      className="flex-1 min-h-0 min-w-0 w-full relative overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      {splitTabs ? (
        <div className="flex h-full w-full min-w-0 overflow-hidden">
          {splitTabs.map((paneTab, index) => {
            const isFocused = paneTab.id === activeTab.id;
            const isLeft = index === 0;
            const widthPct = isLeft ? splitRatio : 100 - splitRatio;

            return (
              <div
                key={paneTab.id}
                className="flex h-full min-w-0 shrink-0"
                style={{ width: `${widthPct}%` }}
              >
                <section
                  aria-label={isLeft ? 'Left split pane' : 'Right split pane'}
                  onMouseDownCapture={() => {
                    if (activeTabId !== paneTab.id) {
                      setActiveTabId(paneTab.id);
                    }
                  }}
                  className="flex flex-col flex-1 min-w-0 h-full overflow-hidden relative"
                >
                  {/* Slim Split Pane Header with Focus Line, Mute, Swap & Close */}
                  <div
                    className="flex items-center justify-between gap-2 h-7 px-2.5 border-b shrink-0 select-none"
                    style={{
                      backgroundColor: 'var(--bg-chrome)',
                      borderColor: 'var(--border-subtle)',
                      boxShadow: isFocused ? 'inset 0 2px 0 0 var(--accent)' : 'none',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveTabId(paneTab.id)}
                      className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span
                        className="text-[11.5px] truncate"
                        style={{
                          color: isFocused ? 'var(--text-primary)' : 'var(--text-muted)',
                          fontWeight: isFocused ? 500 : 400,
                        }}
                      >
                        {paneTab.title || 'New Tab'}
                      </span>
                      {!isInternalUrl(paneTab.url) && (
                        <span
                          className="font-mono-tabular text-[10.5px] truncate hidden md:inline"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          · {getHostnameLabel(paneTab.url)}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleMuteTab(paneTab.id);
                        }}
                        title={paneTab.isMuted ? 'Unmute pane' : 'Mute pane'}
                        aria-label={paneTab.isMuted ? 'Unmute pane' : 'Mute pane'}
                        className="flex items-center justify-center w-5 h-5 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
                        style={{
                          color: paneTab.isMuted ? 'var(--danger)' : 'var(--text-muted)',
                        }}
                      >
                        {paneTab.isMuted ? (
                          <VolumeX className="w-3 h-3" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                      </button>

                      {!isLeft && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSwapSplitPanes();
                          }}
                          title="Swap split panes"
                          aria-label="Swap split panes"
                          className="flex items-center justify-center w-5 h-5 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCloseSplitPane(paneTab.id);
                        }}
                        title="Close this split pane"
                        aria-label="Close this split pane"
                        className="flex items-center justify-center w-5 h-5 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Pane Content */}
                  <div
                    ref={isLeft ? leftPaneRef : rightPaneRef}
                    className={`flex-1 min-h-0 w-full relative overflow-hidden ${
                      isDraggingSplit ? 'pointer-events-none select-none' : ''
                    }`}
                  >
                    {renderViewport(paneTab)}
                  </div>
                </section>

                {/* Draggable Split Resizer Divider */}
                {isLeft && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize split view panes"
                    aria-valuenow={Math.round(splitRatio)}
                    aria-valuemin={25}
                    aria-valuemax={75}
                    tabIndex={0}
                    onPointerDown={handleStartSplitDrag}
                    onDoubleClick={() => setSplitRatio(50)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        setSplitRatio((r) => Math.max(25, r - 5));
                      } else if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        setSplitRatio((r) => Math.min(75, r + 5));
                      }
                    }}
                    title="Drag to resize · Double-click to reset 50/50"
                    className="group relative w-[5px] -mx-[2px] z-20 cursor-col-resize flex items-center justify-center shrink-0"
                  >
                    <span
                      className="w-px h-full transition-colors group-hover:w-[3px] group-hover:bg-[var(--accent)]"
                      style={{
                        backgroundColor: isDraggingSplit
                          ? 'var(--accent)'
                          : 'var(--border-strong)',
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        renderViewport(activeTab)
      )}
    </main>
  );

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden relative"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Shared Click-Outside Backdrop for All Popovers */}
      {activePopover !== 'none' && (
        <div
          aria-hidden="true"
          onClick={() => setActivePopover('none')}
          className="fixed inset-0 z-40"
        />
      )}

      {/* Top Tab Strip (default) */}
      {tabPosition === 'top' && tabStripBlock}

      {/* Minimal Command Bar + Toolbar Popovers */}
      <div className="relative shrink-0">
        <CommandBar
          activeTab={activeTab}
          isSplitActive={Boolean(splitTabs)}
          themePreference={settings.theme}
          searchEngine={settings.searchEngine}
          lowBandwidth={settings.lowBandwidth}
          isBookmarked={isCurrentBookmarked}
          activePopover={activePopover}
          addressInputRef={addressInputRef}
          onNavigateAddress={(raw) => handleNavigateInputForTab(activeTab.id, raw)}
          onBack={() => handleHistoryStepForTab(activeTab.id, -1)}
          onForward={() => handleHistoryStepForTab(activeTab.id, 1)}
          onReload={() => handleReloadForTab(activeTab.id)}
          onToggleReader={() =>
            updateTab(activeTab.id, (t) => ({ ...t, readerMode: !t.readerMode }))
          }
          onToggleBookmark={handleToggleBookmark}
          onToggleSplitView={handleToggleSplitView}
          onToggleMuteTab={() => handleToggleMuteTab(activeTab.id)}
          onOpenInternalRoute={(route) =>
            void navigateTabToUrl(activeTab.id, route, { pushHistory: true })
          }
          onNewTab={(isPrivate) => handleNewTab(isPrivate)}
          onToggleLowBandwidth={handleToggleLowBandwidth}
          onBurnSession={handleRequestBurnSession}
          onSetTheme={(theme) => handleUpdateSettings({ theme })}
          onChangeSearchEngine={(searchEngine) => handleUpdateSettings({ searchEngine })}
          onSetActivePopover={setActivePopover}
        />

        {/* Per-Tab Neel Shield Popover */}
        {activePopover === 'shield' && (
          <ShieldPopover
            tab={activeTab}
            globalShieldEnabled={settings.shieldEnabled}
            isSiteDisabled={isSiteShieldDisabled}
            onToggleSiteOverride={handleToggleSiteShieldOverride}
            onClose={() => setActivePopover('none')}
          />
        )}

        {/* Memory & Tab Sleep Popover */}
        {activePopover === 'memory' && (
          <MemoryPopover
            tabs={tabs}
            activeTabId={activeTab.id}
            autoSleepMinutes={settings.autoSleepMinutes}
            onSleepTab={handleSleepTab}
            onWakeTab={handleWakeTab}
            onTogglePinTab={(tabId) =>
              updateTab(tabId, (t) => ({ ...t, isPinned: !t.isPinned }))
            }
            onSleepAllInactive={handleSleepAllInactive}
            onChangeAutoSleep={(minutes) =>
              handleUpdateSettings({ autoSleepMinutes: minutes })
            }
            onClose={() => setActivePopover('none')}
          />
        )}
      </div>

      {/* Main Content Area (with optional Left or Right Vertical Tab Sidebar) */}
      <div className="flex flex-1 min-h-0 w-full overflow-hidden">
        {tabPosition === 'left' && tabStripBlock}
        {mainViewport}
        {tabPosition === 'right' && tabStripBlock}
      </div>

      {/* Bottom Tab Strip */}
      {tabPosition === 'bottom' && tabStripBlock}

      {/* Session Burn Confirmation Modal */}
      {burnConfirmOpen && (
        <BurnSessionModal
          onCancel={() => setBurnConfirmOpen(false)}
          onConfirm={handleBurnSession}
        />
      )}

      {/* Quiet ephemeral confirmation notice */}
      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-3.5 py-2 rounded-lg border shadow-lg text-xs font-medium pointer-events-none ${
            tabPosition === 'bottom' ? 'bottom-14' : 'bottom-5'
          }`}
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          {statusNotice.startsWith('Session burned') && (
            <Flame className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--danger)' }} />
          )}
          <span>{statusNotice}</span>
        </div>
      )}
    </div>
  );
}
