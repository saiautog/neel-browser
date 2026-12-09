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

/**
 * Every persisted storage slot, in one ordered list. STORAGE_KEYS is typed
 * against it (Record<StorageSlot, string>), so adding a slot without a key —
 * or a key without a slot — is a compile error, and Session Burn wipes exactly
 * `Object.values(STORAGE_KEYS)`. A new slot can no longer be missed by burn.
 */
export const STORAGE_SLOTS = [
  'settings',
  'bookmarks',
  'history',
  'workspaces',
  'downloads',
  'readingList',
  'containers',
  'tabGroups',
  'passwords',
  'speedDial',
  'browserSessions',
  'readingProgress',
  'collectionItems',
  'noteItems',
] as const;

export type StorageSlot = (typeof STORAGE_SLOTS)[number];

export const STORAGE_KEYS: Record<StorageSlot, string> = {
  settings: 'neel.settings.v1',
  bookmarks: 'neel.bookmarks.v1',
  history: 'neel.history.v1',
  workspaces: 'neel.workspaces.v1',
  downloads: 'neel.downloads.v1',
  readingList: 'neel.reading.v1',
  containers: 'neel.containers.v1',
  tabGroups: 'neel.tabgroups.v1',
  passwords: 'neel.passwords.v1',
  speedDial: 'neel.speeddial.v1',
  browserSessions: 'neel.sessions.v1',
  readingProgress: 'neel.readingprogress.v1',
  collectionItems: 'neel.collections.v1',
  noteItems: 'neel.notes.v1',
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
    loadArrayStorage<BrowserWorkspace>(STORAGE_KEYS.workspaces, DEFAULT_WORKSPACES),
  );
  const [settings, setSettings] = useState<BrowserSettings>(() =>
    loadJsonStorage<BrowserSettings>(STORAGE_KEYS.settings, DEFAULT_SETTINGS),
  );
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() =>
    loadArrayStorage<BookmarkItem>(STORAGE_KEYS.bookmarks, []),
  );
  const [history, setHistory] = useState<HistoryRecord[]>(() =>
    loadArrayStorage<HistoryRecord>(STORAGE_KEYS.history, []),
  );
  const [downloads, setDownloads] = useState<DownloadItem[]>(() =>
    loadArrayStorage<DownloadItem>(STORAGE_KEYS.downloads, []),
  );
  const [readingList, setReadingList] = useState<ReadingListItem[]>(() =>
    loadArrayStorage<ReadingListItem>(STORAGE_KEYS.readingList, []),
  );
  const [containers, setContainers] = useState<BrowserContainer[]>(() =>
    loadArrayStorage<BrowserContainer>(STORAGE_KEYS.containers, DEFAULT_CONTAINERS),
  );
  const [tabGroups, setTabGroups] = useState<TabGroup[]>(() =>
    loadArrayStorage<TabGroup>(STORAGE_KEYS.tabGroups, DEFAULT_TAB_GROUPS),
  );
  const [passwords, setPasswords] = useState<SavedPassword[]>(() =>
    loadArrayStorage<SavedPassword>(STORAGE_KEYS.passwords, []),
  );
  const [speedDial, setSpeedDial] = useState<SpeedDialItem[]>(() =>
    loadArrayStorage<SpeedDialItem>(STORAGE_KEYS.speedDial, []),
  );
  const [browserSessions, setBrowserSessions] = useState<BrowserSession[]>(() =>
    loadArrayStorage<BrowserSession>(STORAGE_KEYS.browserSessions, []),
  );
  const [readingProgress, setReadingProgress] = useState<ReadingProgress[]>(() =>
    loadArrayStorage<ReadingProgress>(STORAGE_KEYS.readingProgress, []),
  );
  const [collectionItems, setCollectionItems] = useState<CollectionItem[]>(() =>
    loadArrayStorage<CollectionItem>(STORAGE_KEYS.collectionItems, []),
  );
  const [noteItems, setNoteItems] = useState<NoteItem[]>(() =>
    loadArrayStorage<NoteItem>(STORAGE_KEYS.noteItems, []),
  );

  const skipPersistRef = useRef<Record<StorageSlot, boolean>>(
    Object.fromEntries(STORAGE_SLOTS.map((slot) => [slot, false])) as Record<StorageSlot, boolean>,
  );

  useEffect(() => {
    if (skipPersistRef.current.settings) {
      skipPersistRef.current.settings = false;
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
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
      window.localStorage.setItem(STORAGE_KEYS.bookmarks, JSON.stringify(bookmarks));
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
      window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(history.slice(0, 300)));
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
      window.localStorage.setItem(STORAGE_KEYS.workspaces, JSON.stringify(workspaces));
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
      window.localStorage.setItem(STORAGE_KEYS.downloads, JSON.stringify(persisted));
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
      window.localStorage.setItem(STORAGE_KEYS.readingList, JSON.stringify(readingList));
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
      window.localStorage.setItem(STORAGE_KEYS.containers, JSON.stringify(containers));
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
      window.localStorage.setItem(STORAGE_KEYS.tabGroups, JSON.stringify(tabGroups));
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
      window.localStorage.setItem(STORAGE_KEYS.passwords, JSON.stringify(passwords));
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
      window.localStorage.setItem(STORAGE_KEYS.speedDial, JSON.stringify(speedDial));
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
        STORAGE_KEYS.browserSessions,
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
        STORAGE_KEYS.readingProgress,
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
      window.localStorage.setItem(STORAGE_KEYS.collectionItems, JSON.stringify(collectionItems));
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
      window.localStorage.setItem(STORAGE_KEYS.noteItems, JSON.stringify(noteItems));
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
    skipPersistRef.current = Object.fromEntries(
      STORAGE_SLOTS.map((slot) => [slot, true]),
    ) as Record<StorageSlot, boolean>;

    try {
      // Wipe every registered key; derived from STORAGE_KEYS so a new slot is
      // never forgotten here (parity is compile-checked via Record<StorageSlot>).
      for (const key of Object.values(STORAGE_KEYS)) {
        window.localStorage.removeItem(key);
      }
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
