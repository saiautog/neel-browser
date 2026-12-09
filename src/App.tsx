import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Flame, Volume2, VolumeX, X } from 'lucide-react';
import { BurnSessionModal } from './components/BurnSessionModal';
import { CommandBar } from './components/CommandBar';
import type { ActivePopover } from './components/CommandBar';
import { DownloadsPopover } from './components/DownloadsPopover';
import { MemoryPopover } from './components/MemoryPopover';
import { ShieldPopover } from './components/ShieldPopover';
import { TabStrip } from './components/TabStrip';
import { TabSwitcher } from './components/TabSwitcher';
import { SidebarPanel } from './components/SidebarPanel';
import { SearchSelectionMenu } from './components/SearchSelectionMenu';
import { QuickCommands } from './components/QuickCommands';
import { CollectionsPage } from './components/CollectionsPage';
import { NotesPage } from './components/NotesPage';
import { ReadingListPage } from './components/ReadingListPage';
import { TabViewport } from './components/TabViewport';
import { Search } from 'lucide-react';
import { WorkspacePopover } from './components/WorkspacePopover';
import { useBrowserShortcuts } from './hooks/useBrowserShortcuts';
import { useBrowserStorage } from './hooks/useBrowserStorage';
import { useDownloads } from './hooks/useDownloads';
import { useNativeCapabilities } from './hooks/useNativeCapabilities';
import { useNativeSync } from './hooks/useNativeSync';
import { useSplitView } from './hooks/useSplitView';
import { useStatusNotice } from './hooks/useStatusNotice';
import { useTabZoom } from './hooks/useTabZoom';
import { useWorkspaces } from './hooks/useWorkspaces';
import type {
  BrowseResponse,
  BrowserSettings,
  BrowserTab,
  BrowserWorkspace,
  HttpsWarningState,
  TabPriority,
  ThemePreference,
} from './types/browser';
import {
  createBrowserTab,
  DEFAULT_WORKSPACE_ID,
  getHostnameLabel,
  getInternalTitle,
  INTERNAL_ROUTES,
  isInternalUrl,
  resolveAddressInput,
  upgradeHttpUrlToHttps,
  stripTrackingParamsFromUrl,
  extractTextFragment,
  stripTextFragment,
} from './utils/browserHelpers';
import { readerArticleToMarkdown } from './utils/markdown';
import {
  burnNativeSession,
  closeNativeTab,
  isNativeTauri,
  openNativeTab,
  reloadNativeTab,
  setNativePrivacySettings,
  setNativeTabMuted,
  sleepNativeTab,
  wakeNativeTab,
  findInPage,
  listenNativeFindStats,
  captureTabScreenshot,
  pickDownloadPath,
  printTabToPdf,
  type ViewportRect,
} from './utils/tauriBridge';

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

function parseNativeHttpsFailure(error: unknown): HttpsWarningState | null {
  const raw = error instanceof Error ? error.message : String(error);
  const prefix = 'NEEL_HTTPS_UPGRADE_FAILED|';
  if (!raw.startsWith(prefix)) return null;
  const parts = raw.slice(prefix.length).split('|');
  if (parts.length < 3) return null;
  const [originalHttpUrl, attemptedHttpsUrl, ...reasonParts] = parts;
  return {
    originalHttpUrl,
    attemptedHttpsUrl,
    reason: reasonParts.join('|') || 'This website does not support HTTPS.',
  };
}

export default function App() {
  const {
    workspaces,
    setWorkspaces,
    settings,
    setSettings,
    bookmarks,
    setBookmarks,
    history,
    setHistory,
    downloads,
    setDownloads,
    readingList,
    setReadingList,
    addReadingListItem,
    removeReadingListItem,
    toggleReadingListItem,
    tabGroups,
    containers,
    speedDial,
    passwords,
    addSpeedDialItem,
    updateSpeedDialItem,
    removeSpeedDialItem,
    addPassword,
    removePassword,
    browserSessions,
    saveBrowserSession,
    collectionItems,
    addCollectionItem,
    updateCollectionItem,
    removeCollectionItem,
    noteItems,
    addNoteItem,
    updateNoteItem,
    removeNoteItem,
    recordHistory,
    resetStorageOnBurn,
  } = useBrowserStorage();

  const [tabs, setTabs] = useState<BrowserTab[]>(() => [
    createBrowserTab({ workspaceId: workspaces[0]?.id ?? DEFAULT_WORKSPACE_ID }),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [activePopover, setActivePopover] = useState<ActivePopover>('none');
  const [burnConfirmOpen, setBurnConfirmOpen] = useState(false);
  const [tabSwitcherOpen, setTabSwitcherOpen] = useState(false);
  const [readingListOpen, setReadingListOpen] = useState(false);
  const [sidebarPanelOpen, setSidebarPanelOpen] = useState(false);
  const [quickCommandsOpen, setQuickCommandsOpen] = useState(false);
  const [collectionsOpen, setCollectionsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [selectedText, setSelectedText] = useState({ text: '', x: 0, y: 0 });
  const { statusNotice, flashNotice } = useStatusNotice();

  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const viewportRef = useRef<HTMLElement | null>(null);
  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const rightPaneRef = useRef<HTMLDivElement | null>(null);
  const tabViewportRef = useRef<{
    find: (query: string, direction: 'set' | 'next' | 'prev' | 'clear') => void;
    togglePictureInPicture: () => void;
  } | null>(null);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const nativeMode = isNativeTauri();
  const capabilities = useNativeCapabilities();

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const workspacesRef = useRef(workspaces);
  workspacesRef.current = workspaces;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;

  const activeWorkspaceRef = useRef<BrowserWorkspace>(workspaces[0]);
  const activeTabRef = useRef<BrowserTab>(tabs[0]);

  // --- Session restore ---
  useEffect(() => {
    const latest = browserSessions[0];
    if (
      latest &&
      latest.tabs.length > 0 &&
      tabs.length === 1 &&
      tabs[0].url === INTERNAL_ROUTES.NEWTAB
    ) {
      setTabs(latest.tabs);
      setActiveTabId(latest.tabs[0].id);
      activeTabRef.current = latest.tabs[0];
      flashNotice('Session restored');
    }
  }, []); // run once on mount

  // --- Tab discard / auto-unload ---
  useEffect(() => {
    if (!settings.tabDiscard.enabled) return;
    const thresholdMs = settings.tabDiscard.idleMinutes * 60 * 1000;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const activeId = activeTabIdRef.current;
      setTabs((prev) =>
        prev.map((tab) => {
          if (
            tab.id === activeId ||
            tab.isSleeping ||
            tab.isPinned ||
            isInternalUrl(tab.url) ||
            tab.status === 'discarded' ||
            settings.performance.tabPriority?.[tab.id] === 'high' ||
            settings.performance.tabPriority?.[tab.id] === 'pinned-always'
          ) {
            return tab;
          }
          if (now - tab.lastActiveAt >= thresholdMs) {
            return {
              ...tab,
              isSleeping: true,
              status: 'discarded',
              browseData: null,
              readerMode: false,
              errorMessage: null,
            };
          }
          return tab;
        }),
      );
    }, 10000);
    return () => window.clearInterval(timer);
  }, [settings.tabDiscard, settings.performance.tabPriority]);

  // --- Reading progress ---
  const nativeNavGenerationRef = useRef<Record<string, number>>({});
  const pendingHttpsUpgradeRef = useRef<Record<string, HttpsWarningState | undefined>>({});

  const nextNativeGeneration = useCallback((tabId: string) => {
    const next = (nativeNavGenerationRef.current[tabId] ?? 0) + 1;
    nativeNavGenerationRef.current[tabId] = next;
    return next;
  }, []);

  const reloadNativeWithFreshGeneration = useCallback(
    (tabId: string) => reloadNativeTab(tabId, nextNativeGeneration(tabId)),
    [nextNativeGeneration],
  );

  const {
    activeWorkspaceId,
    setActiveWorkspaceId,
    splitByWorkspace,
    setSplitByWorkspace,
    workspaceLastTabRef,
    handleSelectWorkspace,
    handleCreateWorkspace,
    handleDeleteWorkspace,
    handleMoveTabToWorkspace,
  } = useWorkspaces({
    initialWorkspaceId: workspaces[0]?.id ?? DEFAULT_WORKSPACE_ID,
    workspacesRef,
    setWorkspaces,
    tabsRef,
    setTabs,
    activeTabRef,
    activeTabIdRef,
    activeWorkspaceRef,
    setActiveTabId,
    setActivePopover,
    flashNotice,
  });

  const { adjustNativeZoom, clearTabZoom, clearAllZoom } = useTabZoom({
    nativeMode,
    zoomSupported: capabilities.zoom,
    activeTabRef,
    flashNotice,
  });

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0],
    [workspaces, activeWorkspaceId],
  );
  activeWorkspaceRef.current = activeWorkspace;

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
  activeTabRef.current = activeTab;

  const {
    splitRatio,
    setSplitRatio,
    isDraggingSplit,
    activeSplitPair,
    splitTabs,
    handleToggleSplitView,
    handleOpenTabInSplit,
    handleSwapSplitPanes,
    handleCloseSplitPane,
    handleStartSplitDrag,
  } = useSplitView({
    workspaceTabs,
    activeWorkspaceId,
    splitByWorkspace,
    setSplitByWorkspace,
    activeTabRef,
    activeWorkspaceRef,
    tabsRef,
    setTabs,
    setActiveTabId,
    setActivePopover,
    viewportRef,
  });

  const activeSplitPairRef = useRef(activeSplitPair);
  activeSplitPairRef.current = activeSplitPair;

  const splitTabsRef = useRef(splitTabs);
  splitTabsRef.current = splitTabs;

  const visibleTabIds = useMemo(() => {
    const set = new Set<string>([activeTab.id]);
    if (activeSplitPair) {
      set.add(activeSplitPair[0]);
      set.add(activeSplitPair[1]);
    }
    return set;
  }, [activeTab.id, activeSplitPair]);
  const visibleTabIdsRef = useRef(visibleTabIds);
  visibleTabIdsRef.current = visibleTabIds;

  const updateTab = useCallback((tabId: string, updater: (tab: BrowserTab) => BrowserTab) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
  }, []);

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
      const currentSplit = splitTabsRef.current;
      if (currentSplit) {
        const paneEl =
          currentSplit[0].id === tabId
            ? leftPaneRef.current
            : currentSplit[1].id === tabId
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
    [getViewportRect],
  );

  const isTabNativeRenderable = useCallback(
    (tab: BrowserTab) =>
      !isInternalUrl(tab.url) &&
      !tab.isSleeping &&
      !tab.readerMode &&
      tab.status !== 'error' &&
      tab.status !== 'https-warning',
    [],
  );

  useEffect(() => {
    if (settings.autoSleepMinutes <= 0) return;
    const thresholdMs = settings.autoSleepMinutes * 60 * 1000;

    const timer = window.setInterval(() => {
      const now = Date.now();
      const visible = visibleTabIdsRef.current;
      setTabs((prev) =>
        prev.map((tab) => {
          if (visible.has(tab.id) || tab.isSleeping || tab.isPinned || isInternalUrl(tab.url)) {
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
  }, [settings.autoSleepMinutes, nativeMode]);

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
      const effSettings = options?.overrideSettings ?? settingsRef.current;

      abortTabFetch(tabId);
      setActivePopover('none');

      // Extract Chrome-style text fragment (#:~:text=...) before the URL is
      // sent to the server or webview. The fragment is stored on the tab and
      // applied after the page loads.
      const textFragment = extractTextFragment(targetUrl);
      const cleanUrl = textFragment ? stripTextFragment(targetUrl) : targetUrl;

      if (isInternalUrl(cleanUrl)) {
        const normalized = targetUrl.toLowerCase();
        const title = getInternalTitle(normalized);
        delete pendingHttpsUpgradeRef.current[tabId];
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

      if (nativeMode) {
        const targetTab = tabsRef.current.find((t) => t.id === tabId);
        const privateFlag = options?.isPrivate ?? targetTab?.isPrivate ?? false;
        const willUpgrade =
          /^http:\/\//i.test(cleanUrl) && effSettings.httpsOnly && !allowHttpFallback;
        const displayUrl = willUpgrade ? upgradeHttpUrlToHttps(cleanUrl) : cleanUrl;
        const generation = nextNativeGeneration(tabId);

        if (willUpgrade) {
          pendingHttpsUpgradeRef.current[tabId] = {
            originalHttpUrl: cleanUrl,
            attemptedHttpsUrl: displayUrl,
            reason: 'HTTPS connection could not be established.',
          };
        } else {
          delete pendingHttpsUpgradeRef.current[tabId];
        }

        updateTab(tabId, (tab) => {
          const title = getHostnameLabel(displayUrl) || displayUrl;
          const nextStack = pushHistory
            ? [...tab.historyStack.slice(0, tab.historyIndex + 1), { url: cleanUrl, title }]
            : tab.historyStack;
          return {
            ...tab,
            url: cleanUrl,
            title,
            textFragment,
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
            url: willUpgrade ? cleanUrl : displayUrl,
            rect: getPaneRectForTab(tabId),
            privateMode: privateFlag,
            muted: targetTab?.isMuted ?? false,
            generation,
            allowHttpFallback,
          });
          return;
        } catch (error) {
          if ((nativeNavGenerationRef.current[tabId] ?? 0) !== generation) return;
          delete pendingHttpsUpgradeRef.current[tabId];
          const httpsWarning = parseNativeHttpsFailure(error);
          if (httpsWarning) {
            updateTab(tabId, (tab) => ({
              ...tab,
              status: 'https-warning',
              httpsWarning,
              errorMessage: null,
              lastActiveAt: Date.now(),
            }));
            return;
          }
          const message = error instanceof Error ? error.message : 'The site could not be opened.';
          updateTab(tabId, (tab) => ({
            ...tab,
            status: 'error',
            errorMessage: message,
          }));
        }
        return;
      }

      const controller = new AbortController();
      abortMapRef.current.set(tabId, controller);

      const host = getHostnameLabel(cleanUrl);
      const shieldActiveForSite =
        effSettings.shieldEnabled && !effSettings.shieldDisabledHosts.includes(host);

      const existingTab = tabsRef.current.find((t) => t.id === tabId);
      const privateTabFlag = options?.isPrivate ?? existingTab?.isPrivate ?? false;
      updateTab(tabId, (tab) => {
        const title = host || cleanUrl;
        const nextStack = pushHistory
          ? [...tab.historyStack.slice(0, tab.historyIndex + 1), { url: cleanUrl, title }]
          : tab.historyStack;
        return {
          ...tab,
          url: cleanUrl,
          title,
          textFragment,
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
        url: cleanUrl,
        shield: shieldActiveForSite ? '1' : '0',
        cosmetic: effSettings.cosmeticBlocking ? '1' : '0',
        stripParams: effSettings.stripTrackingParams ? '1' : '0',
        httpsOnly: effSettings.httpsOnly ? '1' : '0',
        lowBandwidth: effSettings.lowBandwidth ? '1' : '0',
        allowHttpFallback: allowHttpFallback ? '1' : '0',
        ...(effSettings.proxyEnabled && effSettings.proxyUrl
          ? { proxy: effSettings.proxyUrl }
          : {}),
        canvas: effSettings.privacy.blockCanvasFingerprint ? '1' : '0',
        audio: effSettings.privacy.blockAudioFingerprint ? '1' : '0',
        webrtc: effSettings.privacy.blockWebRTCLocalIP ? '1' : '0',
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
            originalHttpUrl: data.originalHttpUrl || cleanUrl,
            attemptedHttpsUrl: data.attemptedHttpsUrl || cleanUrl,
            reason:
              data.error || 'This website does not support a secure encrypted HTTPS connection.',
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
          errorMessage: err instanceof Error ? err.message : 'Unable to reach remote website.',
          lastActiveAt: Date.now(),
        }));
      } finally {
        if (abortMapRef.current.get(tabId) === controller) {
          abortMapRef.current.delete(tabId);
        }
      }
    },
    [abortTabFetch, getPaneRectForTab, nativeMode, nextNativeGeneration, recordHistory, updateTab],
  );

  const handleNavigateInputForTab = useCallback(
    (tabId: string, rawInput: string) => {
      // Instant answer results (math, conversions) are shown as a notice,
      // not navigated to.
      if (/^neel:\/\/instant\//i.test(rawInput)) {
        try {
          const parsed = new URL(rawInput);
          const result = parsed.searchParams.get('result');
          if (result) {
            flashNotice(decodeURIComponent(result));
            return;
          }
        } catch {
          // ignore
        }
      }
      const targetUrl = resolveAddressInput(rawInput, settingsRef.current.searchEngine);
      void navigateTabToUrl(tabId, targetUrl, { pushHistory: true });
    },
    [flashNotice, navigateTabToUrl],
  );

  const handleNewTab = useCallback(
    (isPrivate = false, initialUrl?: string, workspaceIdOverride?: string) => {
      const targetWsId = workspaceIdOverride || activeWorkspaceRef.current.id;
      const effectivePrivate = isPrivate && (!nativeMode || capabilities.incognito);
      if (isPrivate && !effectivePrivate) {
        flashNotice('Private tabs are not supported on this platform; opened a standard tab.');
      }
      const fresh = createBrowserTab({
        url: initialUrl,
        isPrivate: effectivePrivate,
        workspaceId: targetWsId,
      });
      setTabs((prev) => [...prev, fresh]);
      if (targetWsId === activeWorkspaceRef.current.id) {
        setActiveTabId(fresh.id);
        setSplitByWorkspace((prev) => ({ ...prev, [targetWsId]: null }));
      }
      if (initialUrl && !isInternalUrl(initialUrl)) {
        void navigateTabToUrl(fresh.id, initialUrl, {
          pushHistory: false,
          isPrivate: effectivePrivate,
        });
      }
      void saveBrowserSession([...tabsRef.current, fresh]);
    },
    [
      capabilities.incognito,
      flashNotice,
      nativeMode,
      navigateTabToUrl,
      saveBrowserSession,
      tabsRef,
    ],
  );

  const handleNavigateBlockedHttp = useCallback(
    (tabId: string, url: string) => {
      void navigateTabToUrl(tabId, url, { pushHistory: true });
    },
    [navigateTabToUrl],
  );

  /** Toolbar/menu internal pages (bookmarks, history, downloads, settings)
   * open in their own tab so the page the user is on is preserved — except an
   * untouched New Tab, which is simply navigated instead of duplicated. */
  const handleOpenInternalRoute = useCallback(
    (route: string) => {
      if (activeTab.url === INTERNAL_ROUTES.NEWTAB) {
        void navigateTabToUrl(activeTab.id, route, { pushHistory: true });
        return;
      }
      handleNewTab(false, route);
    },
    [activeTab, handleNewTab, navigateTabToUrl],
  );

  useNativeSync({
    nativeMode,
    downloadsSupported: capabilities.downloads,
    settings,
    activeTab,
    splitTabs,
    splitRatio,
    overlaysBlockingNative: activePopover !== 'none' || burnConfirmOpen,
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
    onOpenNewTab: handleNewTab,
    onNavigateBlockedHttp: handleNavigateBlockedHttp,
  });

  const handleCloseTab = useCallback(
    (tabId: string) => {
      abortTabFetch(tabId);
      clearTabZoom(tabId);
      delete pendingHttpsUpgradeRef.current[tabId];
      if (nativeMode) {
        void closeNativeTab(tabId);
      }

      const closingTab = tabsRef.current.find((t) => t.id === tabId);
      if (closingTab) {
        // Session-only stack of closed tabs (most recent 20) for reopen.
        closedTabsRef.current = [...closedTabsRef.current.slice(-19), closingTab];
      }
      const currentWsId = activeWorkspaceRef.current.id;
      const wsId = closingTab?.workspaceId || currentWsId;

      setSplitByWorkspace((prev) => {
        const pair = prev[wsId];
        if (!pair || !pair.includes(tabId)) return prev;
        return { ...prev, [wsId]: null };
      });

      setTabs((prev) => {
        const sameWsTabs = prev.filter((t) => t.workspaceId === wsId);
        if (sameWsTabs.length <= 1) {
          const fresh = createBrowserTab({ workspaceId: wsId });
          if (wsId === currentWsId) {
            setActiveTabId(fresh.id);
          }
          return [...prev.filter((t) => t.id !== tabId), fresh];
        }

        const wsIdx = sameWsTabs.findIndex((t) => t.id === tabId);
        const remainingWsTabs = sameWsTabs.filter((t) => t.id !== tabId);
        if (tabId === activeTabIdRef.current && wsId === currentWsId) {
          const next = remainingWsTabs[Math.max(0, wsIdx - 1)] || remainingWsTabs[0];
          setActiveTabId(next.id);
        }
        return prev.filter((t) => t.id !== tabId);
      });

      void saveBrowserSession(tabsRef.current.filter((t) => t.id !== tabId));
    },
    [abortTabFetch, clearTabZoom, nativeMode, saveBrowserSession],
  );

  // Closed tabs remembered for this session only (Ctrl+Shift+T to reopen).
  const closedTabsRef = useRef<BrowserTab[]>([]);

  const handleReopenClosedTab = useCallback(() => {
    const restored = closedTabsRef.current.pop();
    if (!restored) {
      flashNotice('No closed tabs to reopen.');
      return;
    }
    const fresh = createBrowserTab({
      workspaceId: restored.workspaceId,
      isPrivate: restored.isPrivate,
    });
    const tab: BrowserTab = {
      ...fresh,
      url: restored.url,
      title: restored.title,
      isPinned: restored.isPinned,
      isMuted: restored.isMuted,
      historyStack: restored.historyStack.length > 0 ? restored.historyStack : fresh.historyStack,
      historyIndex: restored.historyStack.length > 0 ? restored.historyIndex : 0,
      lastActiveAt: Date.now(),
    };
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
    if (!isInternalUrl(tab.url)) {
      void navigateTabToUrl(tab.id, tab.url, { pushHistory: false, isPrivate: tab.isPrivate });
    }
    flashNotice('Tab restored');
  }, [flashNotice, navigateTabToUrl]);

  const handleToggleTabSwitcher = useCallback(() => {
    setTabSwitcherOpen((prev) => !prev);
  }, []);

  const handleAddToReadingList = useCallback(() => {
    const current = activeTabRef.current;
    if (isInternalUrl(current.url)) return;
    addReadingListItem({
      title: current.title || getHostnameLabel(current.url) || current.url,
      url: current.url,
    });
    flashNotice('Added to reading list');
  }, [addReadingListItem, flashNotice]);

  const handleSearchSelection = useCallback(() => {
    if (!selectedText.text) return;
    const targetUrl = resolveAddressInput(selectedText.text, settingsRef.current.searchEngine);
    void navigateTabToUrl(activeTabIdRef.current, targetUrl, { pushHistory: true });
    setSelectedText({ text: '', x: 0, y: 0 });
  }, [selectedText.text, navigateTabToUrl]);

  const handleDuplicateTab = useCallback(
    (tabId: string) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
      if (!target) return;
      handleNewTab(target.isPrivate, target.url, target.workspaceId);
    },
    [handleNewTab],
  );

  const handleAddTabToGroup = useCallback(
    (tabId: string, groupId: string) => {
      updateTab(tabId, (t) => ({ ...t, groupId }));
      flashNotice('Added to tab group');
    },
    [flashNotice, updateTab],
  );

  const handleRemoveTabFromGroup = useCallback(
    (tabId: string) => {
      updateTab(tabId, (t) => ({ ...t, groupId: undefined }));
      flashNotice('Removed from tab group');
    },
    [flashNotice, updateTab],
  );

  const handleSetTabContainer = useCallback(
    (tabId: string, containerId: string | undefined) => {
      updateTab(tabId, (t) => ({ ...t, containerId }));
      flashNotice('Container updated');
    },
    [flashNotice, updateTab],
  );

  const handleSetTabPriority = useCallback(
    (tabId: string, priority: TabPriority) => {
      updateTab(tabId, (t) => ({ ...t, priority }));
      flashNotice(`Tab priority set to ${priority}`);
    },
    [flashNotice, updateTab],
  );

  const handleCopyCleanLink = useCallback(
    (tabId?: string) => {
      const target = tabsRef.current.find((t) => t.id === (tabId ?? activeTabIdRef.current));
      if (!target) return;
      const clean = stripTrackingParamsFromUrl(target.url);
      if (!navigator.clipboard?.writeText) {
        flashNotice('Clipboard is unavailable in this context.');
        return;
      }
      void navigator.clipboard.writeText(clean).then(
        () =>
          flashNotice(clean === target.url ? 'Link copied (already clean)' : 'Clean link copied'),
        () => flashNotice('Could not copy the link.'),
      );
    },
    [flashNotice],
  );

  const handleCopyAsMarkdown = useCallback(() => {
    const target = activeTabRef.current;
    const article = target.browseData?.readerArticle;
    if (!article || article.blocks.length === 0) {
      flashNotice('No readable content on this page.');
      return;
    }
    if (!navigator.clipboard?.writeText) {
      flashNotice('Clipboard is unavailable in this context.');
      return;
    }
    void navigator.clipboard.writeText(readerArticleToMarkdown(article, target.url)).then(
      () => flashNotice('Page copied as Markdown'),
      () => flashNotice('Could not copy the page.'),
    );
  }, [flashNotice]);

  const handleSavePageAsPdf = useCallback(async () => {
    const target = activeTabRef.current;
    if (isInternalUrl(target.url)) {
      flashNotice('Cannot save internal pages.');
      return;
    }
    const title = (target.title || 'page').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const path = await pickDownloadPath(`${title}.pdf`);
    if (!path) return;
    try {
      await printTabToPdf(target.id, path);
      flashNotice('Page saved as PDF');
    } catch {
      flashNotice('Could not save the page as PDF.');
    }
  }, [flashNotice]);

  const handleCaptureScreenshot = useCallback(async () => {
    const target = activeTabRef.current;
    if (isInternalUrl(target.url)) {
      flashNotice('Cannot capture internal pages.');
      return;
    }
    const title = (target.title || 'page').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const path = await pickDownloadPath(`${title}.png`);
    if (!path) return;
    try {
      await captureTabScreenshot(target.id, path);
      flashNotice('Screenshot saved');
    } catch {
      flashNotice('Could not capture the page.');
    }
  }, [flashNotice]);

  const handleSavePassword = useCallback(() => {
    const target = activeTabRef.current;
    if (isInternalUrl(target.url)) return;
    const host = getHostnameLabel(target.url);
    const username = prompt('Enter username:', '');
    if (username === null) return;
    const password = prompt('Enter password:', '');
    if (password === null) return;
    addPassword({
      host,
      username,
      password,
    });
    flashNotice('Password saved');
  }, [addPassword, flashNotice]);

  const handleGeneratePassword = useCallback(() => {
    const cfg = settings.passwordGenerator;
    const lower = 'abcdefghijklmnopqrstuvwxyz';
    const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const digits = '0123456789';
    const symbols = '!@#$%^&*()-_=+[]{}|;:,.<>?';
    let pool = '';
    if (cfg.includeLowercase) pool += lower;
    if (cfg.includeUppercase) pool += upper;
    if (cfg.includeNumbers) pool += digits;
    if (cfg.includeSymbols) pool += symbols;
    if (!pool) pool = lower + upper + digits;
    let pwd = '';
    for (let i = 0; i < cfg.length; i++) {
      pwd += pool[Math.floor(Math.random() * pool.length)];
    }
    void navigator.clipboard?.writeText(pwd);
    flashNotice('Password generated and copied');
  }, [settings.passwordGenerator, flashNotice]);

  const handleToggleForceDarkMode = useCallback(() => {
    setSettings((prev) => {
      const nextTheme = prev.theme === 'dark' ? 'light' : 'dark';
      return { ...prev, theme: nextTheme as ThemePreference };
    });
    flashNotice('Force dark mode toggled');
  }, [setSettings, flashNotice]);

  const handleSavePageAsHtml = useCallback(() => {
    const target = activeTabRef.current;
    if (isInternalUrl(target.url)) {
      flashNotice('Cannot save internal pages.');
      return;
    }
    const html = target.browseData?.sanitizedHtml;
    if (!html) {
      flashNotice('No page content to save.');
      return;
    }
    const title = (target.title || 'page').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flashNotice('Page saved as HTML');
  }, [flashNotice]);

  const handleSleepOtherTabs = useCallback(
    (tabId: string) => {
      const now = Date.now();
      setTabs((prev) =>
        prev.map((t) => {
          if (t.id === tabId || t.isSleeping || t.isPinned || isInternalUrl(t.url)) return t;
          if (nativeMode) void sleepNativeTab(t.id);
          return { ...t, isSleeping: true, lastActiveAt: now };
        }),
      );
      flashNotice('Other tabs put to sleep');
    },
    [nativeMode, flashNotice],
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      setActiveTabId(tabId);
      setActivePopover('none');
      setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, lastActiveAt: Date.now() } : t)));
      const pair = activeSplitPairRef.current;
      if (pair && !pair.includes(tabId)) {
        setSplitByWorkspace((prev) => ({ ...prev, [activeWorkspaceRef.current.id]: null }));
      }
    },
    [setSplitByWorkspace],
  );

  const handleToggleMuteTab = useCallback(
    (tabId?: string) => {
      const targetId = tabId || activeTabRef.current.id;
      const target = tabsRef.current.find((t) => t.id === targetId);
      if (!target) return;
      const nextMuted = !target.isMuted;
      updateTab(targetId, (t) => ({ ...t, isMuted: nextMuted }));
      if (nativeMode) {
        void setNativeTabMuted(targetId, nextMuted);
      }
      flashNotice(nextMuted ? `Muted "${target.title}"` : `Unmuted "${target.title}"`);
    },
    [flashNotice, nativeMode, updateTab],
  );

  const handleSleepTab = useCallback(
    (tabId: string) => {
      if (visibleTabIdsRef.current.has(tabId)) return;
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
    [abortTabFetch, nativeMode, updateTab],
  );

  const handleWakeTab = useCallback(
    (tabId: string) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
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
    [getPaneRectForTab, nativeMode, navigateTabToUrl, nextNativeGeneration, updateTab],
  );

  const handleSleepAllInactive = useCallback(() => {
    const visible = visibleTabIdsRef.current;
    setTabs((prev) =>
      prev.map((tab) => {
        if (visible.has(tab.id) || tab.isSleeping || tab.isPinned || isInternalUrl(tab.url)) {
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
  }, [abortTabFetch, nativeMode]);

  const handleHistoryStepForTab = useCallback(
    (tabId: string, direction: -1 | 1) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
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
    [navigateTabToUrl, updateTab],
  );

  const handleReloadForTab = useCallback(
    (tabId: string) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
      if (!target) return;
      if (isInternalUrl(target.url)) return;
      if (nativeMode) {
        if (target.status === 'https-warning' || target.status === 'error') {
          void navigateTabToUrl(target.id, target.url, { pushHistory: false });
          return;
        }
        void reloadNativeWithFreshGeneration(target.id);
        return;
      }
      void navigateTabToUrl(target.id, target.url, { pushHistory: false });
    },
    [nativeMode, navigateTabToUrl, reloadNativeWithFreshGeneration],
  );

  const handleBurnSession = useCallback(async () => {
    for (const controller of abortMapRef.current.values()) {
      controller.abort();
    }
    abortMapRef.current.clear();
    pendingHttpsUpgradeRef.current = {};

    let burnWarning: string | null = null;
    if (nativeMode) {
      try {
        await burnNativeSession();
      } catch (error) {
        burnWarning = error instanceof Error ? error.message : String(error);
      }
    }

    resetStorageOnBurn();

    const freshTab = createBrowserTab({ workspaceId: DEFAULT_WORKSPACE_ID });
    workspaceLastTabRef.current = {};
    clearAllZoom();
    setActiveWorkspaceId(DEFAULT_WORKSPACE_ID);
    setSplitByWorkspace({});
    setSplitRatio(50);
    setTabs([freshTab]);
    setActiveTabId(freshTab.id);
    setActivePopover('none');
    setBurnConfirmOpen(false);
    flashNotice(
      burnWarning
        ? `Session burned with warnings · ${burnWarning}`
        : 'Session burned · All tabs, workspaces, history, bookmarks, downloads, and settings reset',
    );
  }, [
    clearAllZoom,
    flashNotice,
    nativeMode,
    resetStorageOnBurn,
    setActiveWorkspaceId,
    setSplitByWorkspace,
    setSplitRatio,
    workspaceLastTabRef,
  ]);

  const handleRequestBurnSession = useCallback(() => {
    setActivePopover('none');
    setBurnConfirmOpen(true);
  }, []);

  const {
    handleOpenDownload,
    handleRevealDownload,
    handleClearDownloads,
    handleWebDownload,
    handlePickDownloadFolder,
    handlePauseDownload,
    handleResumeDownload,
    handleCancelDownload,
    handleKeepDownload,
    handleDiscardDownload,
    handleChooseDownloadPath,
    downloadFolder,
  } = useDownloads({
    nativeMode,
    getSettings: () => settingsRef.current,
    setDownloads,
    flashNotice,
  });

  const handleToggleLowBandwidth = useCallback(() => {
    const currentSettings = settingsRef.current;
    const currentTab = activeTabRef.current;
    const nextLowBandwidth = !currentSettings.lowBandwidth;
    const nextSettings: BrowserSettings = {
      ...currentSettings,
      lowBandwidth: nextLowBandwidth,
    };
    setSettings(nextSettings);
    flashNotice(
      nextLowBandwidth ? 'Low-Bandwidth text-only mode enabled' : 'Standard media mode restored',
    );

    if (!isInternalUrl(currentTab.url)) {
      if (nativeMode) {
        void setNativePrivacySettings({
          shieldEnabled: nextSettings.shieldEnabled,
          httpsOnly: nextSettings.httpsOnly,
          cosmeticBlocking: nextSettings.cosmeticBlocking,
          stripTrackingParams: nextSettings.stripTrackingParams,
          lowBandwidth: nextSettings.lowBandwidth,
          disabledHosts: nextSettings.shieldDisabledHosts,
          blockDangerousDownloads: nextSettings.blockDangerousDownloads,
          askWhereToSave: nextSettings.askWhereToSave,
          proxyUrl:
            nextSettings.proxyEnabled && nextSettings.proxyUrl ? nextSettings.proxyUrl : null,
          blockCanvasFingerprint: nextSettings.privacy.blockCanvasFingerprint,
          blockAudioFingerprint: nextSettings.privacy.blockAudioFingerprint,
          blockWebRtcLocalIp: nextSettings.privacy.blockWebRTCLocalIP,
        }).then(() => reloadNativeWithFreshGeneration(currentTab.id));
      } else {
        void navigateTabToUrl(currentTab.id, currentTab.url, {
          pushHistory: false,
          overrideSettings: nextSettings,
        });
      }
    }
  }, [flashNotice, nativeMode, navigateTabToUrl, reloadNativeWithFreshGeneration, setSettings]);

  const handleNavigateInternal = useCallback(
    (tabId: string, route: string) => {
      void navigateTabToUrl(tabId, route, { pushHistory: true });
    },
    [navigateTabToUrl],
  );

  useBrowserShortcuts({
    nativeMode,
    activeTabRef,
    workspacesRef,
    activePopover,
    burnConfirmOpen,
    addressInputRef,
    setActivePopover,
    setBurnConfirmOpen,
    onNavigateInternal: handleNavigateInternal,
    onNewTab: handleNewTab,
    onCloseTab: handleCloseTab,
    onReloadTab: handleReloadForTab,
    onAdjustNativeZoom: adjustNativeZoom,
    onRequestBurnSession: handleRequestBurnSession,
    onToggleMuteTab: handleToggleMuteTab,
    onToggleSplitView: handleToggleSplitView,
    onSelectWorkspace: handleSelectWorkspace,
    onHistoryStep: handleHistoryStepForTab,
  });

  const handleUpdateSettings = useCallback(
    (patch: Partial<BrowserSettings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
    },
    [setSettings],
  );

  const handleToggleSiteShieldOverride = useCallback(
    (hostname: string) => {
      const currentSettings = settingsRef.current;
      const currentTab = activeTabRef.current;
      const exists = currentSettings.shieldDisabledHosts.includes(hostname);
      const nextDisabled = exists
        ? currentSettings.shieldDisabledHosts.filter((h) => h !== hostname)
        : [...currentSettings.shieldDisabledHosts, hostname];
      const nextSettings: BrowserSettings = {
        ...currentSettings,
        shieldDisabledHosts: nextDisabled,
      };
      setSettings(nextSettings);

      if (!isInternalUrl(currentTab.url)) {
        if (nativeMode) {
          void setNativePrivacySettings({
            shieldEnabled: nextSettings.shieldEnabled,
            httpsOnly: nextSettings.httpsOnly,
            cosmeticBlocking: nextSettings.cosmeticBlocking,
            stripTrackingParams: nextSettings.stripTrackingParams,
            lowBandwidth: nextSettings.lowBandwidth,
            disabledHosts: nextSettings.shieldDisabledHosts,
            blockDangerousDownloads: nextSettings.blockDangerousDownloads,
            askWhereToSave: nextSettings.askWhereToSave,
            proxyUrl:
              nextSettings.proxyEnabled && nextSettings.proxyUrl ? nextSettings.proxyUrl : null,
            blockCanvasFingerprint: nextSettings.privacy.blockCanvasFingerprint,
            blockAudioFingerprint: nextSettings.privacy.blockAudioFingerprint,
            blockWebRtcLocalIp: nextSettings.privacy.blockWebRTCLocalIP,
          }).then(() => reloadNativeWithFreshGeneration(currentTab.id));
        } else {
          void navigateTabToUrl(currentTab.id, currentTab.url, {
            pushHistory: false,
            overrideSettings: nextSettings,
          });
        }
      }
    },
    [nativeMode, navigateTabToUrl, reloadNativeWithFreshGeneration, setSettings],
  );

  const isCurrentBookmarked = useMemo(
    () => !isInternalUrl(activeTab.url) && bookmarks.some((b) => b.url === activeTab.url),
    [activeTab.url, bookmarks],
  );

  const handleToggleBookmark = useCallback(() => {
    const currentTab = activeTabRef.current;
    if (isInternalUrl(currentTab.url)) return;
    setBookmarks((prev) => {
      if (prev.some((b) => b.url === currentTab.url)) {
        return prev.filter((b) => b.url !== currentTab.url);
      }
      return [
        {
          id: `bm-${Date.now()}`,
          title: currentTab.title || getHostnameLabel(currentTab.url) || currentTab.url,
          url: currentTab.url,
          createdAt: Date.now(),
        },
        ...prev,
      ];
    });
  }, [setBookmarks]);

  // --- Find in page (Ctrl+F) ---
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findCount, setFindCount] = useState({ total: 0, active: 0 });
  const openFind = useCallback(() => {
    if (isInternalUrl(activeTabRef.current.url)) {
      flashNotice('Find in page is available on web pages.');
      return;
    }
    setFindOpen(true);
  }, [flashNotice]);

  const sendFind = useCallback(
    (query: string, direction: 'set' | 'next' | 'prev') => {
      if (nativeMode) {
        void findInPage(activeTabIdRef.current, query, direction);
      } else {
        tabViewportRef.current?.find(query, direction);
      }
    },
    [nativeMode],
  );

  const closeFind = useCallback(() => {
    setFindOpen(false);
    setFindCount({ total: 0, active: 0 });
    // Clear the in-page selection/highlight on the active tab.
    if (nativeMode) {
      void findInPage(activeTabIdRef.current, '', 'set');
    } else {
      tabViewportRef.current?.find('', 'set');
    }
  }, [nativeMode]);

  const handleTogglePictureInPicture = useCallback(() => {
    if (isInternalUrl(activeTabRef.current.url)) return;
    tabViewportRef.current?.togglePictureInPicture();
  }, []);

  const handleFindResult = useCallback((result: { count: number; active: number }) => {
    setFindCount({ total: result.count, active: result.active });
  }, []);

  // Close find when switching tabs.
  useEffect(() => {
    setFindOpen(false);
    setFindCount({ total: 0, active: 0 });
  }, [activeTab.id]);

  useEffect(() => {
    if (!nativeMode) return;
    let unlisten: (() => void) | undefined;
    void listenNativeFindStats((payload) => {
      setFindCount({ total: payload.count, active: payload.active });
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [nativeMode]);

  // Global hotkeys: Ctrl+Shift+T reopen closed tab, Ctrl+F find in page.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 't') {
        event.preventDefault();
        handleReopenClosedTab();
      } else if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        handleToggleTabSwitcher();
      } else if (event.ctrlKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        setQuickCommandsOpen((prev) => !prev);
      } else if (
        event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'f'
      ) {
        event.preventDefault();
        openFind();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleReopenClosedTab, openFind, handleToggleTabSwitcher]);

  // Save session on unload
  useEffect(() => {
    const onBeforeUnload = () => {
      void saveBrowserSession(tabsRef.current);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveBrowserSession]);

  // Media session integration
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const mediaSession = navigator.mediaSession;
    mediaSession.setActionHandler('play', () => {
      const video = document.querySelector('video');
      video?.play();
    });
    mediaSession.setActionHandler('pause', () => {
      const video = document.querySelector('video');
      video?.pause();
    });
    mediaSession.setActionHandler('previoustrack', () => {
      void navigateTabToUrl(activeTab.id, activeTab.url, { pushHistory: false });
    });
    mediaSession.setActionHandler('nexttrack', () => {
      const tabs = tabsRef.current;
      const idx = tabs.findIndex((t) => t.id === activeTabIdRef.current);
      const next = tabs[idx + 1] || tabs[0];
      if (next) void navigateTabToUrl(next.id, next.url, { pushHistory: false });
    });
  }, [navigateTabToUrl]);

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
      downloads={downloads}
      nativeMode={nativeMode}
      downloadsSupported={capabilities.downloads}
      downloadFolder={downloadFolder}
      onPickDownloadFolder={handlePickDownloadFolder}
      onUpdateSettings={handleUpdateSettings}
      onChangeSearchEngine={(searchEngine) => handleUpdateSettings({ searchEngine })}
      onNavigateInput={handleNavigateInputForTab}
      onNavigateUrl={(tabId, url, opts) => void navigateTabToUrl(tabId, url, opts)}
      onOpenNewTab={(isPrivate, url) => handleNewTab(isPrivate, url)}
      onWakeTab={handleWakeTab}
      onReloadTab={handleReloadForTab}
      onDownloadLink={handleWebDownload}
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
      onOpenDownload={handleOpenDownload}
      onRevealDownload={handleRevealDownload}
      onPauseDownload={handlePauseDownload}
      onResumeDownload={handleResumeDownload}
      onCancelDownload={handleCancelDownload}
      onKeepDownload={handleKeepDownload}
      onDiscardDownload={handleDiscardDownload}
      onChooseDownloadPath={handleChooseDownloadPath}
      onClearDownloads={handleClearDownloads}
      ref={tabViewportRef}
      onFindStats={(count, active) => handleFindResult({ count, active })}
      onSelection={(text, x, y) => setSelectedText({ text, x, y })}
      onTogglePictureInPicture={handleTogglePictureInPicture}
      speedDial={speedDial}
      onAddSpeedDialItem={addSpeedDialItem}
      onUpdateSpeedDialItem={updateSpeedDialItem}
      onRemoveSpeedDialItem={removeSpeedDialItem}
      passwords={passwords}
      onAddPassword={addPassword}
      onRemovePassword={removePassword}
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
        onTogglePinTab={(tabId) => updateTab(tabId, (t) => ({ ...t, isPinned: !t.isPinned }))}
        onSleepTab={handleSleepTab}
        onWakeTab={handleWakeTab}
        onDuplicateTab={handleDuplicateTab}
        onSleepOtherTabs={() => handleSleepOtherTabs(activeTab.id)}
        flashNotice={flashNotice}
        onOpenTabInSplit={handleOpenTabInSplit}
        onMoveTabToWorkspace={handleMoveTabToWorkspace}
        onNewTab={() => handleNewTab(false)}
        nativeMode={nativeMode}
        minTabWidthPx={settings.minTabWidthPx}
        tabGroups={tabGroups}
        onAddTabToGroup={handleAddTabToGroup}
        onRemoveTabFromGroup={handleRemoveTabFromGroup}
        containers={containers}
        onSetTabContainer={handleSetTabContainer}
        onSetTabPriority={handleSetTabPriority}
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

                  <div
                    ref={isLeft ? leftPaneRef : rightPaneRef}
                    className={`flex-1 min-h-0 w-full relative overflow-hidden ${
                      isDraggingSplit ? 'pointer-events-none select-none' : ''
                    }`}
                  >
                    {renderViewport(paneTab)}
                  </div>
                </section>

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
                        backgroundColor: isDraggingSplit ? 'var(--accent)' : 'var(--border-strong)',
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
      {findOpen && !isInternalUrl(activeTab.url) && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-50 flex w-[340px] flex-col gap-1 pointer-events-none">
          <div className="flex items-center gap-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-3 py-2 shadow-xl pointer-events-auto w-full">
            <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              autoFocus
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                sendFind(e.target.value, 'set');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault();
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  sendFind(findQuery, 'next');
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  sendFind(findQuery, 'prev');
                }
              }}
              placeholder="Find in page"
              className="flex-1 bg-transparent text-xs outline-none placeholder-[var(--text-muted)]"
              style={{ color: 'var(--text-primary)' }}
            />
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => sendFind(findQuery, 'prev')}
                title="Previous match"
                className="flex items-center justify-center w-7 h-7 rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => sendFind(findQuery, 'next')}
                title="Next match"
                className="flex items-center justify-center w-7 h-7 rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                ›
              </button>
              <button
                type="button"
                onClick={closeFind}
                title="Close find"
                className="flex items-center justify-center w-7 h-7 rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
          {findCount.total > 0 && (
            <div
              className="text-[10px] text-center text-[var(--text-muted)] pointer-events-auto"
              style={{ userSelect: 'none' }}
            >
              {findCount.active} of {findCount.total}
            </div>
          )}
        </div>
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
      {activePopover !== 'none' && (
        <div
          aria-hidden="true"
          onClick={() => setActivePopover('none')}
          className="fixed inset-0 z-40"
        />
      )}

      {tabPosition === 'top' && tabStripBlock}

      <div className="relative shrink-0">
        <CommandBar
          activeTab={activeTab}
          isSplitActive={Boolean(splitTabs)}
          themePreference={settings.theme}
          searchEngine={settings.searchEngine}
          lowBandwidth={settings.lowBandwidth}
          isBookmarked={isCurrentBookmarked}
          downloads={downloads}
          history={history}
          bookmarks={bookmarks}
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
          onOpenInternalRoute={handleOpenInternalRoute}
          onNewTab={(isPrivate) => handleNewTab(isPrivate)}
          onToggleLowBandwidth={handleToggleLowBandwidth}
          onReopenClosedTab={handleReopenClosedTab}
          onCopyCleanLink={handleCopyCleanLink}
          onBurnSession={handleRequestBurnSession}
          onSetTheme={(theme) => handleUpdateSettings({ theme })}
          onChangeSearchEngine={(searchEngine) => handleUpdateSettings({ searchEngine })}
          onSetActivePopover={setActivePopover}
          onToggleTabSwitcher={handleToggleTabSwitcher}
          onOpenReadingList={() => setReadingListOpen(true)}
          onAddToReadingList={handleAddToReadingList}
          onSavePageAsHtml={handleSavePageAsHtml}
          onCopyAsMarkdown={handleCopyAsMarkdown}
          nativeMode={nativeMode}
          onSavePageAsPdf={() => void handleSavePageAsPdf()}
          onCaptureScreenshot={() => void handleCaptureScreenshot()}
          onTogglePictureInPicture={handleTogglePictureInPicture}
          onToggleSidebar={() => setSidebarPanelOpen(!sidebarPanelOpen)}
          onSavePassword={handleSavePassword}
          onGeneratePassword={handleGeneratePassword}
          onToggleForceDarkMode={handleToggleForceDarkMode}
          onOpenCollections={() => setCollectionsOpen(true)}
          onOpenNotes={() => setNotesOpen(true)}
        />

        {activePopover === 'shield' && (
          <ShieldPopover
            tab={activeTab}
            globalShieldEnabled={settings.shieldEnabled}
            isSiteDisabled={isSiteShieldDisabled}
            onToggleSiteOverride={handleToggleSiteShieldOverride}
            onClose={() => setActivePopover('none')}
          />
        )}

        {activePopover === 'downloads' && (
          <DownloadsPopover
            downloads={downloads}
            nativeMode={nativeMode}
            downloadsSupported={capabilities.downloads}
            onOpenDownload={handleOpenDownload}
            onRevealDownload={handleRevealDownload}
            onClearDownloads={handleClearDownloads}
            onPauseDownload={handlePauseDownload}
            onResumeDownload={handleResumeDownload}
            onCancelDownload={handleCancelDownload}
            onKeepDownload={handleKeepDownload}
            onDiscardDownload={handleDiscardDownload}
            onChooseDownloadPath={handleChooseDownloadPath}
            onOpenDownloadsPage={() => {
              setActivePopover('none');
              handleOpenInternalRoute(INTERNAL_ROUTES.DOWNLOADS);
            }}
            onClose={() => setActivePopover('none')}
          />
        )}

        {activePopover === 'memory' && (
          <MemoryPopover
            tabs={tabs}
            activeTabId={activeTab.id}
            autoSleepMinutes={settings.autoSleepMinutes}
            onSleepTab={handleSleepTab}
            onWakeTab={handleWakeTab}
            onTogglePinTab={(tabId) => updateTab(tabId, (t) => ({ ...t, isPinned: !t.isPinned }))}
            onSleepAllInactive={handleSleepAllInactive}
            onChangeAutoSleep={(minutes) => handleUpdateSettings({ autoSleepMinutes: minutes })}
            onClose={() => setActivePopover('none')}
          />
        )}
      </div>

      {sidebarPanelOpen && (
        <SidebarPanel
          open={true}
          onClose={() => setSidebarPanelOpen(false)}
          bookmarks={bookmarks}
          history={history}
          downloads={downloads}
          onOpenBookmark={(url) => {
            setSidebarPanelOpen(false);
            void navigateTabToUrl(activeTab.id, url, { pushHistory: true });
          }}
          onOpenHistory={(url) => {
            setSidebarPanelOpen(false);
            void navigateTabToUrl(activeTab.id, url, { pushHistory: true });
          }}
          onOpenDownload={(item) => {
            setSidebarPanelOpen(false);
            void handleOpenDownload(item);
          }}
          onDeleteHistory={(id) => setHistory((prev) => prev.filter((h) => h.id !== id))}
        />
      )}

      {quickCommandsOpen && (
        <QuickCommands
          open={true}
          onClose={() => setQuickCommandsOpen(false)}
          commands={[
            { name: 'New Tab', desc: 'Open a new tab', action: () => handleNewTab(false) },
            {
              name: 'New Private Tab',
              desc: 'Open a new private tab',
              action: () => handleNewTab(true),
            },
            {
              name: 'Duplicate Tab',
              desc: 'Duplicate the current tab',
              action: () => handleDuplicateTab(activeTab.id),
            },
            {
              name: 'Reopen Closed Tab',
              desc: 'Restore the last closed tab',
              action: handleReopenClosedTab,
            },
            {
              name: 'Close Tab',
              desc: 'Close the current tab',
              action: () => handleCloseTab(activeTab.id),
            },
            {
              name: 'Mute Tab',
              desc: 'Mute or unmute current tab',
              action: () => handleToggleMuteTab(activeTab.id),
            },
            {
              name: 'Reader View',
              desc: 'Toggle reader view',
              action: () => updateTab(activeTab.id, (t) => ({ ...t, readerMode: !t.readerMode })),
            },
            { name: 'Split View', desc: 'Toggle split view', action: handleToggleSplitView },
            {
              name: 'Bookmarks',
              desc: 'Open bookmarks page',
              action: () => handleOpenInternalRoute(INTERNAL_ROUTES.BOOKMARKS),
            },
            {
              name: 'History',
              desc: 'Open history page',
              action: () => handleOpenInternalRoute(INTERNAL_ROUTES.HISTORY),
            },
            {
              name: 'Downloads',
              desc: 'Open downloads page',
              action: () => handleOpenInternalRoute(INTERNAL_ROUTES.DOWNLOADS),
            },
            {
              name: 'Settings',
              desc: 'Open settings page',
              action: () => handleOpenInternalRoute(INTERNAL_ROUTES.SETTINGS),
            },
            {
              name: 'Burn Session',
              desc: 'Clear all browsing data',
              action: handleRequestBurnSession,
            },
          ]}
        />
      )}

      {collectionsOpen && (
        <CollectionsPage
          items={collectionItems}
          onAddItem={({ name, urls }) => addCollectionItem({ name, urls: urls || [] })}
          onRemoveItem={removeCollectionItem}
          onOpenItem={(url, newTab) => {
            setCollectionsOpen(false);
            if (newTab) handleNewTab(false, url);
            else void navigateTabToUrl(activeTab.id, url, { pushHistory: true });
          }}
          onRemoveUrl={(collectionId, url) => {
            updateCollectionItem(collectionId, {
              urls:
                collectionItems.find((c) => c.id === collectionId)?.urls.filter((u) => u !== url) ||
                [],
            });
          }}
        />
      )}

      {notesOpen && (
        <NotesPage
          items={noteItems}
          onAddItem={({ title, content }) => addNoteItem({ title, content })}
          onRemoveItem={removeNoteItem}
          onUpdateItem={(id, patch) => updateNoteItem(id, patch)}
        />
      )}

      {tabSwitcherOpen && (
        <TabSwitcher
          open={true}
          onClose={() => setTabSwitcherOpen(false)}
          tabs={workspaceTabs}
          activeTabId={activeTab.id}
          onSelectTab={handleSelectTab}
          onCloseTab={handleCloseTab}
          onDuplicateTab={handleDuplicateTab}
        />
      )}

      {selectedText.text && (
        <SearchSelectionMenu
          open={true}
          text={selectedText.text}
          x={selectedText.x}
          y={selectedText.y}
          searchEngine={settings.searchEngine}
          onSearch={handleSearchSelection}
          onClose={() => setSelectedText({ text: '', x: 0, y: 0 })}
        />
      )}

      {readingListOpen && (
        <ReadingListPage
          items={readingList}
          onAddItem={({ title, url }) => {
            addReadingListItem({ title, url });
            setReadingListOpen(false);
            flashNotice('Added to reading list');
          }}
          onRemoveItem={removeReadingListItem}
          onToggleRead={toggleReadingListItem}
          onOpenItem={(item, newTab) => {
            setReadingListOpen(false);
            if (newTab) {
              handleNewTab(false, item.url);
            } else {
              void navigateTabToUrl(activeTab.id, item.url, { pushHistory: true });
            }
          }}
          onClearRead={() => {
            setReadingList(readingList.filter((i) => i.isRead));
            setReadingListOpen(false);
          }}
        />
      )}

      <div className="flex flex-1 min-h-0 w-full overflow-hidden">
        {tabPosition === 'left' && tabStripBlock}
        {mainViewport}
        {tabPosition === 'right' && tabStripBlock}
      </div>

      {tabPosition === 'bottom' && tabStripBlock}

      {burnConfirmOpen && (
        <BurnSessionModal
          onCancel={() => setBurnConfirmOpen(false)}
          onConfirm={handleBurnSession}
        />
      )}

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
