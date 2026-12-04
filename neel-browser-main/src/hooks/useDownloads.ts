import { useCallback, useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { DownloadItem } from '../types/browser';
import {
  getDownloadFolder,
  openDownloadedFile,
  pickDownloadFolder,
  revealDownloadedFile,
} from '../utils/tauriBridge';

const DOWNLOAD_FOLDER_PROMPTED_KEY = 'neel:download-folder-prompted';

interface UseDownloadsParams {
  nativeMode: boolean;
  setDownloads: Dispatch<SetStateAction<DownloadItem[]>>;
  flashNotice: (message: string) => void;
}

export interface DownloadsActions {
  handleOpenDownload: (item: DownloadItem) => Promise<void>;
  handleRevealDownload: (item: DownloadItem) => Promise<void>;
  handleClearDownloads: () => void;
  handleWebDownload: (url: string, fileName: string, isPrivate: boolean) => Promise<void>;
  handlePickDownloadFolder: () => Promise<void>;
  downloadFolder: string | null;
}

export function useDownloads({
  nativeMode,
  setDownloads,
  flashNotice,
}: UseDownloadsParams): DownloadsActions {
  const [downloadFolder, setDownloadFolder] = useState<string | null>(null);

  // On first run in native mode, prompt once to choose a download folder.
  useEffect(() => {
    if (!nativeMode) return;
    let cancelled = false;
    void (async () => {
      try {
        const folder = await getDownloadFolder();
        if (!cancelled) setDownloadFolder(folder);
        const prompted = localStorage.getItem(DOWNLOAD_FOLDER_PROMPTED_KEY);
        if (!prompted) {
          localStorage.setItem(DOWNLOAD_FOLDER_PROMPTED_KEY, '1');
          const picked = await pickDownloadFolder();
          if (!cancelled && picked) {
            setDownloadFolder(picked);
            flashNotice(`Downloads will be saved to ${picked}`);
          }
        }
      } catch {
        // Ignore; the default Downloads folder remains in use.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nativeMode, flashNotice]);

  const handlePickDownloadFolder = useCallback(async () => {
    if (!nativeMode) {
      flashNotice('Choose a download folder in the native desktop app.');
      return;
    }
    try {
      const picked = await pickDownloadFolder();
      if (picked) {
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
    setDownloads([]);
    flashNotice('Download history cleared');
  }, [flashNotice, setDownloads]);

  const handleWebDownload = useCallback(
    async (url: string, fileName: string, isPrivate: boolean) => {
      const startedAt = Date.now();
      const downloadId = `web-dl-${startedAt}-${Math.random().toString(36).slice(2, 8)}`;
      const safeName =
        (fileName || 'download')
          .replace(/[\\/:*?"<>|]+/g, '_')
          .trim()
          .slice(0, 180) || 'download';

      const startedItem: DownloadItem = {
        id: downloadId,
        fileName: safeName,
        status: 'started',
        path: null,
        url,
        startedAt,
        completedAt: null,
        isPrivate,
      };
      setDownloads((prev) => [startedItem, ...prev].slice(0, 200));
      flashNotice(`Downloading ${safeName}...`);

      try {
        const response = await fetch(
          `/api/download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(safeName)}`,
        );
        if (!response.ok) {
          let message = `HTTP ${response.status}`;
          try {
            const payload = (await response.json()) as { error?: string };
            if (payload.error) message = payload.error;
          } catch {
            // Keep the status message.
          }
          throw new Error(message);
        }

        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = safeName;
        anchor.rel = 'noopener';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);

        setDownloads((prev) =>
          prev.map((item) =>
            item.id === downloadId
              ? { ...item, status: 'finished', completedAt: Date.now() }
              : item,
          ),
        );
        flashNotice(`Saved ${safeName}`);
      } catch (error) {
        setDownloads((prev) =>
          prev.map((item) =>
            item.id === downloadId ? { ...item, status: 'failed', completedAt: Date.now() } : item,
          ),
        );
        flashNotice(`Download failed · ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    [flashNotice, setDownloads],
  );

  return {
    handleOpenDownload,
    handleRevealDownload,
    handleClearDownloads,
    handleWebDownload,
    handlePickDownloadFolder,
    downloadFolder,
  };
}
