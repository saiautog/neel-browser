import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BookmarkItem,
  BrowserSettings,
  BrowserContainer,
  BrowserTab,
  BrowserWorkspace,
  BrowserSession,
  CollectionItem,
  DownloadItem,
  HistoryRecord,
  NoteItem,
  ReadingListItem,
  ReadingProgress,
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
  BROWSER_SESSIONS: 'neel.sessions.v1',
  READING_PROGRESS: 'neel.readingprogress.v1',
  COLLECTION_ITEMS: 'neel.collections.v1',
  NOTE_ITEMS: 'neel.notes.v1',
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
  const [browserSessions, setBrowserSessions] = useState<BrowserSession[]>(() =>
    loadArrayStorage<BrowserSession>(STORAGE_KEYS.BROWSER_SESSIONS, []),
  );
  const [readingProgress, setReadingProgress] = useState<ReadingProgress[]>(() =>
    loadArrayStorage<ReadingProgress>(STORAGE_KEYS.READING_PROGRESS, []),
  );
  const [collectionItems, setCollectionItems] = useState<CollectionItem[]>(() =>
    loadArrayStorage<CollectionItem>(STORAGE_KEYS.COLLECTION_ITEMS, []),
  );
  const [noteItems, setNoteItems] = useState<NoteItem[]>(() =>
    loadArrayStorage<NoteItem>(STORAGE_KEYS.NOTE_ITEMS, []),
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
    browserSessions: false,
    readingProgress: false,
    collectionItems: false,
    noteItems: false,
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
    if (skipPersistRef.current.browserSessions) {
      skipPersistRef.current.browserSessions = false;
      return;
    }
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.BROWSER_SESSIONS,
        JSON.stringify(browserSessions.slice(0, 50)),
      );
    } catch {
      // ignore
    }
  }, [browserSessions]);

  useEffect(() => {
    if (skipPersistRef.current.readingProgress) {
      skipPersistRef.current.readingProgress = false;
      return;
    }
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.READING_PROGRESS,
        JSON.stringify(readingProgress.slice(0, 500)),
      );
    } catch {
      // ignore
    }
  }, [readingProgress]);

  useEffect(() => {
    if (skipPersistRef.current.collectionItems) {
      skipPersistRef.current.collectionItems = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.COLLECTION_ITEMS, JSON.stringify(collectionItems));
    } catch {
      // ignore
    }
  }, [collectionItems]);

  useEffect(() => {
    if (skipPersistRef.current.noteItems) {
      skipPersistRef.current.noteItems = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.NOTE_ITEMS, JSON.stringify(noteItems));
    } catch {
      // ignore
    }
  }, [noteItems]);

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

  // --- Browser Sessions ---
  const saveBrowserSession = useCallback((tabs: BrowserTab[]) => {
    setBrowserSessions((prev) => {
      const next = [{ id: `sess-${Date.now()}`, tabs, savedAt: Date.now() }, ...prev];
      return next.slice(0, 50);
    });
  }, []);

  const removeBrowserSession = useCallback((id: string) => {
    setBrowserSessions((prev) => prev.filter((s) => s.id !== id));
  }, []);

  // --- Reading Progress ---
  const updateReadingProgress = useCallback((tabId: string, url: string, scrollPercent: number) => {
    setReadingProgress((prev) => {
      const existing = prev.find((p) => p.tabId === tabId);
      if (existing) {
        return prev.map((p) =>
          p.tabId === tabId ? { ...p, scrollPercent, savedAt: Date.now() } : p,
        );
      }
      return [
        ...prev,
        { id: `prog-${Date.now()}`, tabId, url, scrollPercent, savedAt: Date.now() },
      ].slice(0, 500);
    });
  }, []);

  const removeReadingProgress = useCallback((tabId: string) => {
    setReadingProgress((prev) => prev.filter((p) => p.tabId !== tabId));
  }, []);

  // --- Collections ---
  const addCollectionItem = useCallback(
    (item: Omit<CollectionItem, 'id' | 'createdAt' | 'updatedAt'>) => {
      setCollectionItems((prev) => [
        ...prev,
        {
          ...item,
          id: `coll-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ]);
    },
    [setCollectionItems],
  );

  const updateCollectionItem = useCallback(
    (id: string, patch: Partial<CollectionItem>) => {
      setCollectionItems((prev) =>
        prev.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c)),
      );
    },
    [setCollectionItems],
  );

  const removeCollectionItem = useCallback(
    (id: string) => {
      setCollectionItems((prev) => prev.filter((c) => c.id !== id));
    },
    [setCollectionItems],
  );

  // --- Notes ---
  const addNoteItem = useCallback(
    (note: Omit<NoteItem, 'id' | 'createdAt' | 'updatedAt'>) => {
      setNoteItems((prev) => [
        ...prev,
        {
          ...note,
          id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        },
      ]);
    },
    [setNoteItems],
  );

  const updateNoteItem = useCallback(
    (id: string, patch: Partial<NoteItem>) => {
      setNoteItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n)),
      );
    },
    [setNoteItems],
  );

  const removeNoteItem = useCallback(
    (id: string) => {
      setNoteItems((prev) => prev.filter((n) => n.id !== id));
    },
    [setNoteItems],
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
      browserSessions: true,
      readingProgress: true,
      collectionItems: true,
      noteItems: true,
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
      window.localStorage.removeItem(STORAGE_KEYS.BROWSER_SESSIONS);
      window.localStorage.removeItem(STORAGE_KEYS.READING_PROGRESS);
      window.localStorage.removeItem(STORAGE_KEYS.COLLECTION_ITEMS);
      window.localStorage.removeItem(STORAGE_KEYS.NOTE_ITEMS);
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
    setBrowserSessions([]);
    setReadingProgress([]);
    setCollectionItems([]);
    setNoteItems([]);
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
    browserSessions,
    setBrowserSessions,
    saveBrowserSession,
    removeBrowserSession,
    readingProgress,
    setReadingProgress,
    updateReadingProgress,
    removeReadingProgress,
    collectionItems,
    setCollectionItems,
    addCollectionItem,
    updateCollectionItem,
    removeCollectionItem,
    noteItems,
    setNoteItems,
    addNoteItem,
    updateNoteItem,
    removeNoteItem,
    recordHistory,
    resetStorageOnBurn,
  };
}
