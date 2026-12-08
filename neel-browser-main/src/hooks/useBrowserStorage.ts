import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BookmarkItem,
  BrowserSettings,
  BrowserContainer,
  BrowserWorkspace,
  DownloadItem,
  HistoryRecord,
  ReadingListItem,
  SavedPassword,
  SpeedDialItem,
  TabGroup,
} from '../types/browser';
import { DEFAULT_SETTINGS, DEFAULT_WORKSPACES, isInternalUrl } from '../utils/browserHelpers';

const STORAGE_KEYS = {
  SETTINGS: 'neel.settings.v1',
  BOOKMARKS: 'neel.bookmarks.v1',
  HISTORY: 'neel.history.v1',
  WORKSPACES: 'neel.workspaces.v1',
  DOWNLOADS: 'neel.downloads.v1',
  READING_LIST: 'neel.reading.v1',
  CONTAINERS: 'neel.containers.v1',
  TAB_GROUPS: 'neel.tabgroups.v1',
  PASSWORDS: 'neel.passwords.v1',
  SPEED_DIAL: 'neel.speeddial.v1',
};

const DEFAULT_CONTAINERS: BrowserContainer[] = [
  { id: 'container-personal', name: 'Personal', color: '#3b82f6', icon: 'Home' },
  { id: 'container-work', name: 'Work', color: '#ef4444', icon: 'Briefcase' },
  { id: 'container-banking', name: 'Banking', color: '#10b981', icon: 'Shield' },
  { id: 'container-shopping', name: 'Shopping', color: '#f59e0b', icon: 'ShoppingCart' },
];

const DEFAULT_TAB_GROUPS: TabGroup[] = [];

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

export function useBrowserStorage() {
  const [workspaces, setWorkspaces] = useState<BrowserWorkspace[]>(() =>
    loadArrayStorage<BrowserWorkspace>(STORAGE_KEYS.WORKSPACES, DEFAULT_WORKSPACES),
  );
  const [settings, setSettings] = useState<BrowserSettings>(() =>
    loadJsonStorage<BrowserSettings>(STORAGE_KEYS.SETTINGS, DEFAULT_SETTINGS),
  );
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    loadArrayStorage<BookmarkItem>(STORAGE_KEYS.BOOKMARKS, []),
  );
  const [history, setHistory] = useState<HistoryRecord[]>(() =>
    loadArrayStorage<HistoryRecord>(STORAGE_KEYS.HISTORY, []),
  );
  const [downloads, setDownloads] = useState<DownloadItem[]>(() =>
    loadArrayStorage<DownloadItem>(STORAGE_KEYS.DOWNLOADS, []),
  );
  const [readingList, setReadingList] = useState<ReadingListItem[]>(() =>
    loadArrayStorage<ReadingListItem>(STORAGE_KEYS.READING_LIST, []),
  );
  const [containers, setContainers] = useState<BrowserContainer[]>(() =>
    loadArrayStorage<BrowserContainer>(STORAGE_KEYS.CONTAINERS, DEFAULT_CONTAINERS),
  );
  const [tabGroups, setTabGroups] = useState<TabGroup[]>(() =>
    loadArrayStorage<TabGroup>(STORAGE_KEYS.TAB_GROUPS, DEFAULT_TAB_GROUPS),
  );
  const [passwords, setPasswords] = useState<SavedPassword[]>(() =>
    loadArrayStorage<SavedPassword>(STORAGE_KEYS.PASSWORDS, []),
  );
  const [speedDial, setSpeedDial] = useState<SpeedDialItem[]>(() =>
    loadArrayStorage<SpeedDialItem>(STORAGE_KEYS.SPEED_DIAL, []),
  );

  const skipPersistRef = useRef({
    settings: false,
    bookmarks: false,
    history: false,
    workspaces: false,
    downloads: false,
    readingList: false,
    containers: false,
    tabGroups: false,
    passwords: false,
    speedDial: false,
  });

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

  useEffect(() => {
    if (skipPersistRef.current.downloads) {
      skipPersistRef.current.downloads = false;
      return;
    }
    try {
      // Private downloads are session-only and never written to disk. Blob URLs
      // from web-mode downloads only live as long as the page, so drop them.
      const persisted = downloads
        .filter((item) => !item.isPrivate)
        .slice(0, 200)
        .map((item) =>
          item.path && item.path.startsWith('blob:') ? { ...item, path: null } : item,
        );
      window.localStorage.setItem(STORAGE_KEYS.DOWNLOADS, JSON.stringify(persisted));
    } catch {
      // ignore
    }
  }, [downloads]);

  useEffect(() => {
    if (skipPersistRef.current.readingList) {
      skipPersistRef.current.readingList = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.READING_LIST, JSON.stringify(readingList));
    } catch {
      // ignore
    }
  }, [readingList]);

  useEffect(() => {
    if (skipPersistRef.current.containers) {
      skipPersistRef.current.containers = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.CONTAINERS, JSON.stringify(containers));
    } catch {
      // ignore
    }
  }, [containers]);

  useEffect(() => {
    if (skipPersistRef.current.tabGroups) {
      skipPersistRef.current.tabGroups = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.TAB_GROUPS, JSON.stringify(tabGroups));
    } catch {
      // ignore
    }
  }, [tabGroups]);

  useEffect(() => {
    if (skipPersistRef.current.passwords) {
      skipPersistRef.current.passwords = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.PASSWORDS, JSON.stringify(passwords));
    } catch {
      // ignore
    }
  }, [passwords]);

  useEffect(() => {
    if (skipPersistRef.current.speedDial) {
      skipPersistRef.current.speedDial = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.SPEED_DIAL, JSON.stringify(speedDial));
    } catch {
      // ignore
    }
  }, [speedDial]);

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      root.classList.toggle('dark', dark);
    };

    applyTheme();
    if (settings.theme === 'system') {
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
    return undefined;
  }, [settings.theme]);

  const recordHistory = useCallback((url: string, title: string, isPrivate: boolean) => {
    if (isPrivate || isInternalUrl(url)) return;
    setHistory((prev) => {
      const filtered = prev.filter((item) => item.url !== url);
      return [
        {
          id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: title || url,
          url,
          visitedAt: Date.now(),
        },
        ...filtered,
      ].slice(0, 300);
    });
  }, []);

  const addReadingListItem = useCallback(
    (item: Omit<ReadingListItem, 'id' | 'addedAt' | 'isRead'>) => {
      setReadingList((prev) => {
        if (prev.some((i) => i.url === item.url)) return prev;
        return [
          {
            ...item,
            id: `read-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            addedAt: Date.now(),
            isRead: false,
          },
          ...prev,
        ];
      });
    },
    [setReadingList],
  );

  const removeReadingListItem = useCallback(
    (id: string) => {
      setReadingList((prev) => prev.filter((i) => i.id !== id));
    },
    [setReadingList],
  );

  const toggleReadingListItem = useCallback(
    (id: string) => {
      setReadingList((prev) => prev.map((i) => (i.id === id ? { ...i, isRead: !i.isRead } : i)));
    },
    [setReadingList],
  );

  // --- Containers ---
  const addContainer = useCallback(
    (container: Omit<BrowserContainer, 'id'>) => {
      setContainers((prev) => [
        ...prev,
        { ...container, id: `cont-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ]);
    },
    [setContainers],
  );

  const updateContainer = useCallback(
    (id: string, patch: Partial<BrowserContainer>) => {
      setContainers((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    },
    [setContainers],
  );

  const removeContainer = useCallback(
    (id: string) => {
      setContainers((prev) => prev.filter((c) => c.id !== id));
    },
    [setContainers],
  );

  // --- Tab Groups ---
  const addTabGroup = useCallback(
    (group: Omit<TabGroup, 'id'>) => {
      setTabGroups((prev) => [
        ...prev,
        { ...group, id: `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ]);
    },
    [setTabGroups],
  );

  const updateTabGroup = useCallback(
    (id: string, patch: Partial<TabGroup>) => {
      setTabGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
    },
    [setTabGroups],
  );

  const removeTabGroup = useCallback(
    (id: string) => {
      setTabGroups((prev) => prev.filter((g) => g.id !== id));
      // Ungroup tabs that were in this group
      // handled in App via updateTab; exposed here for symmetry
      void id;
    },
    [setTabGroups],
  );

  // --- Passwords ---
  const addPassword = useCallback(
    (password: Omit<SavedPassword, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = Date.now();
      setPasswords((prev) => [
        ...prev.filter((p) => p.host !== password.host || p.username !== password.username),
        {
          ...password,
          id: `pwd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: now,
          updatedAt: now,
        },
      ]);
    },
    [setPasswords],
  );

  const removePassword = useCallback(
    (id: string) => {
      setPasswords((prev) => prev.filter((p) => p.id !== id));
    },
    [setPasswords],
  );

  const getPasswordsForHost = useCallback(
    (host: string) => {
      return passwords.filter((p) => p.host === host);
    },
    [passwords],
  );

  // --- Speed Dial ---
  const addSpeedDialItem = useCallback(
    (item: Omit<SpeedDialItem, 'id'>) => {
      setSpeedDial((prev) => [
        ...prev,
        { ...item, id: `sd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
      ]);
    },
    [setSpeedDial],
  );

  const updateSpeedDialItem = useCallback(
    (id: string, patch: Partial<SpeedDialItem>) => {
      setSpeedDial((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    },
    [setSpeedDial],
  );

  const removeSpeedDialItem = useCallback(
    (id: string) => {
      setSpeedDial((prev) => prev.filter((i) => i.id !== id));
    },
    [setSpeedDial],
  );

  const reorderSpeedDialItems = useCallback(
    (items: SpeedDialItem[]) => {
      setSpeedDial(items);
    },
    [setSpeedDial],
  );

  const resetStorageOnBurn = useCallback(() => {
    skipPersistRef.current = {
      settings: true,
      bookmarks: true,
      history: true,
      workspaces: true,
      downloads: true,
      readingList: true,
      containers: true,
      tabGroups: true,
      passwords: true,
      speedDial: true,
    };

    try {
      window.localStorage.removeItem(STORAGE_KEYS.SETTINGS);
      window.localStorage.removeItem(STORAGE_KEYS.BOOKMARKS);
      window.localStorage.removeItem(STORAGE_KEYS.HISTORY);
      window.localStorage.removeItem(STORAGE_KEYS.WORKSPACES);
      window.localStorage.removeItem(STORAGE_KEYS.DOWNLOADS);
      window.localStorage.removeItem(STORAGE_KEYS.READING_LIST);
      window.localStorage.removeItem(STORAGE_KEYS.CONTAINERS);
      window.localStorage.removeItem(STORAGE_KEYS.TAB_GROUPS);
      window.localStorage.removeItem(STORAGE_KEYS.PASSWORDS);
      window.localStorage.removeItem(STORAGE_KEYS.SPEED_DIAL);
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

    setWorkspaces(DEFAULT_WORKSPACES.map((workspace) => ({ ...workspace })));
    setSettings({ ...DEFAULT_SETTINGS, shieldDisabledHosts: [] });
    setBookmarks([]);
    setHistory([]);
    setDownloads([]);
    setReadingList([]);
    setContainers([...DEFAULT_CONTAINERS]);
    setTabGroups([]);
    setPasswords([]);
    setSpeedDial([]);
  }, []);

  return {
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
    containers,
    setContainers,
    addContainer,
    updateContainer,
    removeContainer,
    tabGroups,
    setTabGroups,
    addTabGroup,
    updateTabGroup,
    removeTabGroup,
    passwords,
    setPasswords,
    addPassword,
    removePassword,
    getPasswordsForHost,
    speedDial,
    setSpeedDial,
    addSpeedDialItem,
    updateSpeedDialItem,
    removeSpeedDialItem,
    reorderSpeedDialItems,
    recordHistory,
    resetStorageOnBurn,
  };
}
