import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BookmarkItem,
  BrowserSettings,
  BrowserWorkspace,
  DownloadItem,
  HistoryRecord,
  ReadingListItem,
} from '../types/browser';
import { DEFAULT_SETTINGS, DEFAULT_WORKSPACES, isInternalUrl } from '../utils/browserHelpers';

const STORAGE_KEYS = {
  SETTINGS: 'neel.settings.v1',
  BOOKMARKS: 'neel.bookmarks.v1',
  HISTORY: 'neel.history.v1',
  WORKSPACES: 'neel.workspaces.v1',
  DOWNLOADS: 'neel.downloads.v1',
  READING_LIST: 'neel.reading.v1',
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

  const skipPersistRef = useRef({
    settings: false,
    bookmarks: false,
    history: false,
    workspaces: false,
    downloads: false,
    readingList: false,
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

  const resetStorageOnBurn = useCallback(() => {
    skipPersistRef.current = {
      settings: true,
      bookmarks: true,
      history: true,
      workspaces: true,
      downloads: true,
      readingList: true,
    };

    try {
      window.localStorage.removeItem(STORAGE_KEYS.SETTINGS);
      window.localStorage.removeItem(STORAGE_KEYS.BOOKMARKS);
      window.localStorage.removeItem(STORAGE_KEYS.HISTORY);
      window.localStorage.removeItem(STORAGE_KEYS.WORKSPACES);
      window.localStorage.removeItem(STORAGE_KEYS.DOWNLOADS);
      window.localStorage.removeItem(STORAGE_KEYS.READING_LIST);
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
    recordHistory,
    resetStorageOnBurn,
  };
}
