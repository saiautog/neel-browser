import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { BrowserSettings, DownloadItem } from '../types/browser';
import {
  downloadCancel,
  downloadDiscard,
  downloadMeta,
  downloadPause,
  downloadResume,
  downloadStart,
  getDownloadFolder,
  openDownloadedFile,
  pickDownloadFolder,
  pickDownloadPath,
  revealDownloadedFile,
  setDownloadFolder as setNativeDownloadFolder,
} from '../utils/tauriBridge';
import type { WebDownloadController } from '../utils/webDownload';
import { fetchDownloadMeta, startWebDownload } from '../utils/webDownload';

const DOWNLOAD_FOLDER_KEY = 'neel:download-folder';

/** MIME types that are safe to auto-open in a new tab in web mode. */
const AUTO_OPENABLE_MIME_PREFIXES = ['image/', 'text/', 'application/pdf', 'video/', 'audio/'];

interface UseDownloadsParams {
  nativeMode: boolean;
  getSettings: () => BrowserSettings;
  setDownloads: Dispatch<SetStateAction<DownloadItem[]>>;
  flashNotice: (message: string) => void;
}

export interface DownloadsActions {
  handleOpenDownload: (item: DownloadItem) => Promise<void>;
  handleRevealDownload: (item: DownloadItem) => Promise<void>;
  handleClearDownloads: () => void;
  handleWebDownload: (url: string, fileName: string, isPrivate: boolean) => Promise<void>;
  handlePickDownloadFolder: () => Promise<void>;
  handlePauseDownload: (item: DownloadItem) => void;
  handleResumeDownload: (item: DownloadItem) => void;
  handleCancelDownload: (item: DownloadItem) => void;
  handleKeepDownload: (item: DownloadItem) => void;
  handleDiscardDownload: (item: DownloadItem) => void;
  handleChooseDownloadPath: (item: DownloadItem) => Promise<void>;
  downloadFolder: string | null;
}

function sanitizeWebName(fileName: string): string {
  return (
    (fileName || 'download')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim()
      .slice(0, 180) || 'download'
  );
}

function baseItem(fields: Partial<DownloadItem> & { id: string; fileName: string }): DownloadItem {
  return {
    status: 'started',
    path: null,
    url: null,
    startedAt: Date.now(),
    completedAt: null,
    isPrivate: false,
    receivedBytes: 0,
    totalBytes: null,
    speedBytesPerSec: null,
    danger: null,
    mimeType: null,
    awaitingPath: false,
    ...fields,
  };
}

export function useDownloads({
  nativeMode,
  getSettings,
  setDownloads,
  flashNotice,
}: UseDownloadsParams): DownloadsActions {
  const [downloadFolder, setDownloadFolder] = useState<string | null>(null);
  const webControllersRef = useRef<Map<string, WebDownloadController>>(new Map());

  // Restore the download folder chosen in a previous session (native mode).
  useEffect(() => {
    if (!nativeMode) return;
    let cancelled = false;
    void (async () => {
      try {
        let stored = localStorage.getItem(DOWNLOAD_FOLDER_KEY);
        if (stored) {
          try {
            await setNativeDownloadFolder(stored);
          } catch {
            localStorage.removeItem(DOWNLOAD_FOLDER_KEY);
            stored = null;
          }
        }
        const folder = stored ?? (await getDownloadFolder());
        if (!cancelled) setDownloadFolder(folder);
      } catch {
        // Ignore; the default Downloads folder remains in use.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nativeMode]);

  // Cancel any in-flight web downloads when the app unmounts.
  useEffect(() => {
    const controllers = webControllersRef.current;
    return () => {
      controllers.forEach((controller) => controller.cancel());
    };
  }, []);

  const handlePickDownloadFolder = useCallback(async () => {
    if (!nativeMode) {
      flashNotice('Choose a download folder in the native desktop app.');
      return;
    }
    try {
      const picked = await pickDownloadFolder();
      if (picked) {
        localStorage.setItem(DOWNLOAD_FOLDER_KEY, picked);
        setDownloadFolder(picked);
        flashNotice(`Downloads will be saved to ${picked}`);
      }
    } catch (error) {
      flashNotice(
        `Could not choose folder · ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }, [nativeMode, flashNotice]);

  const handleOpenDownload = useCallback(
    async (item: DownloadItem) => {
      if (item.path && nativeMode) {
        try {
          await openDownloadedFile(item.path);
          return;
        } catch (error) {
          flashNotice(
            `Could not open file · ${error instanceof Error ? error.message : String(error)}`,
          );
          return;
        }
      }
      if (item.url) {
        window.open(item.url, '_blank', 'noopener,noreferrer');
        return;
      }
      flashNotice(
        nativeMode ? 'This download has no saved file path.' : 'Open the saved file in Downloads.',
      );
    },
    [flashNotice, nativeMode],
  );

  const handleRevealDownload = useCallback(
    async (item: DownloadItem) => {
      if (!item.path || !nativeMode) {
        flashNotice('Show in folder is available in the native desktop app.');
        return;
      }
      try {
        await revealDownloadedFile(item.path);
      } catch (error) {
        flashNotice(
          `Could not show file · ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
    [flashNotice, nativeMode],
  );

  const handleClearDownloads = useCallback(() => {
    webControllersRef.current.forEach((controller) => controller.cancel());
    webControllersRef.current.clear();
    setDownloads([]);
    flashNotice('Download history cleared');
  }, [flashNotice, setDownloads]);

  /** Web mode: stream /api/download with progress, pause/resume (Range), cancel. */
  const startWebDownloadFlow = useCallback(
    (url: string, fileName: string, isPrivate: boolean) => {
      const settings = getSettings();
      const proxy = settings.proxyEnabled && settings.proxyUrl ? settings.proxyUrl : '';
      const safeName = sanitizeWebName(fileName);
      const startedAt = Date.now();
      const downloadId = `web-dl-${startedAt}-${Math.random().toString(36).slice(2, 8)}`;

      const upsert = (patch: Partial<DownloadItem>) =>
        setDownloads((prev) =>
          prev.map((item) => (item.id === downloadId ? { ...item, ...patch } : item)),
        );

      setDownloads((prev) =>
        [
          baseItem({
            id: downloadId,
            fileName: safeName,
            url,
            isPrivate,
            startedAt,
          }),
          ...prev,
        ].slice(0, 200),
      );
      flashNotice(`Downloading ${safeName}...`);

      void (async () => {
        try {
          const meta = await fetchDownloadMeta(url, safeName, proxy);
          const finalName = sanitizeWebName(meta.fileName) || safeName;
          upsert({
            fileName: finalName,
            totalBytes: meta.totalBytes,
            danger: meta.danger,
            mimeType: meta.contentType,
          });

          const controller = startWebDownload({
            url,
            fileName: finalName,
            meta,
            askWhereToSave: settings.askWhereToSave,
            proxy,
            onUpdate: (progress) => {
              upsert({
                status: progress.status,
                receivedBytes: progress.receivedBytes,
                totalBytes: progress.totalBytes,
                speedBytesPerSec: progress.speedBytesPerSec,
                danger: progress.danger,
                path: progress.objectUrl ?? (progress.status === 'finished' ? finalName : null),
                completedAt:
                  progress.status === 'finished' ||
                  progress.status === 'failed' ||
                  progress.status === 'cancelled'
                    ? Date.now()
                    : null,
              });
              if (progress.status === 'finished') {
                flashNotice(`Saved ${finalName}`);
                if (
                  settings.autoOpenDownloads &&
                  progress.objectUrl &&
                  AUTO_OPENABLE_MIME_PREFIXES.some((prefix) =>
                    (meta.contentType || '').startsWith(prefix),
                  )
                ) {
                  window.open(progress.objectUrl, '_blank', 'noopener,noreferrer');
                }
              } else if (progress.status === 'failed') {
                flashNotice(`Download failed · ${finalName}`);
              } else if (progress.status === 'blocked') {
                flashNotice(`Blocked for safety · ${finalName}`);
              }
            },
          });
          webControllersRef.current.set(downloadId, controller);
          try {
            await controller.promise;
          } finally {
            webControllersRef.current.delete(downloadId);
          }
        } catch (error) {
          upsert({
            status: 'failed',
            completedAt: Date.now(),
          });
          flashNotice(
            `Download failed · ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      })();
    },
    [flashNotice, getSettings, setDownloads],
  );

  /** Native mode: probe via Rust, then start the managed download. */
  const startNativeDownloadFlow = useCallback(
    async (url: string, fileName: string, isPrivate: boolean) => {
      const settings = getSettings();
      const startedAt = Date.now();
      const downloadId = `native-dl-${startedAt}-${Math.random().toString(36).slice(2, 8)}`;

      let meta = null;
      try {
        meta = await downloadMeta(url);
      } catch {
        meta = null;
      }
      const safeName = sanitizeWebName(meta?.fileName || fileName);
      const danger = meta?.danger ?? null;

      if (danger && danger.level === 'dangerous' && settings.blockDangerousDownloads) {
        setDownloads((prev) =>
          [
            baseItem({
              id: downloadId,
              fileName: safeName,
              url,
              isPrivate,
              startedAt,
              status: 'blocked',
              danger,
              totalBytes: meta?.totalBytes ?? null,
              mimeType: meta?.contentType ?? null,
            }),
            ...prev,
          ].slice(0, 200),
        );
        flashNotice(`Blocked for safety · ${safeName}`);
        return;
      }

      let path: string | null = null;
      if (settings.askWhereToSave) {
        try {
          path = await pickDownloadPath(safeName);
        } catch {
          path = null;
        }
        if (!path) {
          setDownloads((prev) =>
            [
              baseItem({
                id: downloadId,
                fileName: safeName,
                url,
                isPrivate,
                startedAt,
                status: 'cancelled',
                completedAt: Date.now(),
                danger,
                totalBytes: meta?.totalBytes ?? null,
                mimeType: meta?.contentType ?? null,
              }),
              ...prev,
            ].slice(0, 200),
          );
          return;
        }
      }

      setDownloads((prev) =>
        [
          baseItem({
            id: downloadId,
            fileName: safeName,
            url,
            isPrivate,
            startedAt,
            danger,
            totalBytes: meta?.totalBytes ?? null,
            mimeType: meta?.contentType ?? null,
          }),
          ...prev,
        ].slice(0, 200),
      );
      flashNotice(`Downloading ${safeName}...`);

      try {
        await downloadStart({
          id: downloadId,
          url,
          path,
          fileName: safeName,
          isPrivate,
          confirmDanger: danger?.level === 'dangerous',
        });
      } catch (error) {
        setDownloads((prev) =>
          prev.map((item) =>
            item.id === downloadId
              ? {
                  ...item,
                  status: 'failed',
                  completedAt: Date.now(),
                }
              : item,
          ),
        );
        flashNotice(`Download failed · ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    [flashNotice, getSettings, setDownloads],
  );

  const handleWebDownload = useCallback(
    async (url: string, fileName: string, isPrivate: boolean) => {
      if (nativeMode) {
        await startNativeDownloadFlow(url, fileName, isPrivate);
      } else {
        startWebDownloadFlow(url, fileName, isPrivate);
      }
    },
    [nativeMode, startNativeDownloadFlow, startWebDownloadFlow],
  );

  const handlePauseDownload = useCallback(
    (item: DownloadItem) => {
      if (nativeMode) {
        void downloadPause(item.id);
      } else {
        webControllersRef.current.get(item.id)?.pause();
      }
    },
    [nativeMode],
  );

  const handleResumeDownload = useCallback(
    (item: DownloadItem) => {
      if (nativeMode) {
        void downloadResume(item.id);
      } else {
        webControllersRef.current.get(item.id)?.resume();
      }
    },
    [nativeMode],
  );

  const handleCancelDownload = useCallback(
    (item: DownloadItem) => {
      if (nativeMode) {
        void downloadCancel(item.id);
      } else {
        webControllersRef.current.get(item.id)?.cancel();
      }
      setDownloads((prev) =>
        prev.map((entry) =>
          entry.id === item.id && (entry.status === 'started' || entry.status === 'paused')
            ? { ...entry, status: 'cancelled', completedAt: Date.now() }
            : entry,
        ),
      );
    },
    [nativeMode, setDownloads],
  );

  const handleKeepDownload = useCallback(
    (item: DownloadItem) => {
      if (nativeMode) {
        void downloadStart({
          id: item.id,
          url: item.url ?? '',
          fileName: item.fileName,
          isPrivate: item.isPrivate,
          confirmDanger: true,
        });
        setDownloads((prev) =>
          prev.map((entry) =>
            entry.id === item.id
              ? {
                  ...entry,
                  status: 'started',
                  danger: { level: 'warning', reason: entry.danger?.reason ?? 'Kept by user' },
                }
              : entry,
          ),
        );
      } else {
        webControllersRef.current.get(item.id)?.keepDangerous();
      }
    },
    [nativeMode, setDownloads],
  );

  const handleDiscardDownload = useCallback(
    (item: DownloadItem) => {
      if (nativeMode) {
        void downloadDiscard(item.id);
      } else {
        webControllersRef.current.get(item.id)?.cancel();
        webControllersRef.current.delete(item.id);
      }
      setDownloads((prev) => prev.filter((entry) => entry.id !== item.id));
      flashNotice(`Discarded ${item.fileName}`);
    },
    [flashNotice, nativeMode, setDownloads],
  );

  const handleChooseDownloadPath = useCallback(
    async (item: DownloadItem) => {
      if (!nativeMode || !item.url) return;
      try {
        const picked = await pickDownloadPath(item.fileName);
        if (!picked) return;
        await downloadStart({
          id: item.id,
          url: item.url,
          path: picked,
          fileName: item.fileName,
          isPrivate: item.isPrivate,
        });
        setDownloads((prev) =>
          prev.map((entry) =>
            entry.id === item.id ? { ...entry, status: 'started', path: picked } : entry,
          ),
        );
      } catch (error) {
        flashNotice(
          `Could not start download · ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
    [flashNotice, nativeMode, setDownloads],
  );

  return {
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
  };
}
