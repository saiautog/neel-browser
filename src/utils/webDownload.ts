import type { DownloadDanger, DownloadStatus } from '../types/browser';

/**
 * Web-mode download engine. Streams /api/download through fetch() so the UI
 * gets live progress, and supports pause (abort + Range resume), cancel, and
 * danger-confirm retries — mirroring Chrome's download shelf behavior.
 */

export interface WebDownloadMeta {
  fileName: string;
  contentType: string;
  totalBytes: number | null;
  finalUrl: string;
  danger: DownloadDanger | null;
}

export interface WebDownloadProgress {
  status: DownloadStatus;
  receivedBytes: number;
  totalBytes: number | null;
  speedBytesPerSec: number | null;
  danger: DownloadDanger | null;
  /** Object URL of the finished file, valid until the page unloads. */
  objectUrl: string | null;
}

export interface WebDownloadController {
  pause: () => void;
  resume: () => void;
  cancel: () => void;
  /** Re-start a blocked (dangerous) download with confirm=1. */
  keepDangerous: () => void;
  promise: Promise<void>;
}

const PROGRESS_EMIT_MS = 200;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function downloadUrl(url: string, fileName: string, extra = ''): string {
  return `/api/download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(fileName)}${extra}`;
}

export async function fetchDownloadMeta(
  url: string,
  fileName = '',
  proxy = '',
): Promise<WebDownloadMeta> {
  const proxyParam = proxy ? `&proxy=${encodeURIComponent(proxy)}` : '';
  const response = await fetch(downloadUrl(url, fileName, `&meta=1${proxyParam}`));
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // keep status message
    }
    throw new Error(message);
  }
  const payload = (await response.json()) as {
    fileName?: string;
    contentType?: string;
    totalBytes?: number | null;
    finalUrl?: string;
    danger?: DownloadDanger | null;
  };
  return {
    fileName: payload.fileName || fileName || 'download',
    contentType: payload.contentType || 'application/octet-stream',
    totalBytes: typeof payload.totalBytes === 'number' ? payload.totalBytes : null,
    finalUrl: payload.finalUrl || url,
    danger: payload.danger ?? null,
  };
}

function parseContentRangeTotal(header: string | null): number | null {
  if (!header) return null;
  const match = /\/(\d+)$/.exec(header.trim());
  return match ? Number(match[1]) : null;
}

interface StartOptions {
  url: string;
  fileName: string;
  meta: WebDownloadMeta;
  askWhereToSave: boolean;
  proxy?: string;
  onUpdate: (progress: WebDownloadProgress) => void;
}

export function startWebDownload(options: StartOptions): WebDownloadController {
  const { url, fileName, meta, askWhereToSave, proxy = '', onUpdate } = options;

  let paused = false;
  let cancelled = false;
  let keepRequested = false;
  let abort: AbortController | null = null;

  let received = 0;
  let total: number | null = meta.totalBytes;
  let danger: DownloadDanger | null = meta.danger;
  const chunks: BlobPart[] = [];

  let lastEmitAt = 0;
  let lastEmitBytes = 0;

  const emit = (status: DownloadStatus, speed: number | null, objectUrl: string | null = null) => {
    onUpdate({
      status,
      receivedBytes: received,
      totalBytes: total,
      speedBytesPerSec: speed,
      danger,
      objectUrl,
    });
  };

  const emitProgress = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmitAt < PROGRESS_EMIT_MS) return;
    const elapsedSec = (now - lastEmitAt) / 1000;
    const speed = elapsedSec > 0 ? (received - lastEmitBytes) / elapsedSec : null;
    lastEmitAt = now;
    lastEmitBytes = received;
    emit(paused ? 'paused' : 'started', paused ? null : speed);
  };

  const waitIfPaused = async (): Promise<boolean> => {
    while (paused && !cancelled) {
      await sleep(100);
    }
    return !cancelled;
  };

  const saveBlob = async (blob: Blob): Promise<string> => {
    // Prefer the File System Access API ("ask where to save") when available.
    const picker = (
      window as unknown as {
        showSaveFilePicker?: (options: { suggestedName: string }) => Promise<{
          createWritable: () => Promise<{
            write: (data: Blob) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>;
      }
    ).showSaveFilePicker;
    if (askWhereToSave && typeof picker === 'function') {
      try {
        const handle = await picker({ suggestedName: fileName });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return fileName;
      } catch {
        // User cancelled the picker or the API failed: fall back to a download.
      }
    }
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
    return objectUrl;
  };

  const run = async (confirmDanger: boolean): Promise<void> => {
    // Blocked dangerous files wait for an explicit "keep" from the user.
    if (danger && danger.level === 'dangerous' && !confirmDanger) {
      emit('blocked', null);
      while (!cancelled && !keepRequested) {
        await sleep(150);
      }
      if (cancelled) {
        emit('cancelled', null);
        return;
      }
      danger = { level: 'warning', reason: 'Kept by user despite safety warning' };
      emit('started', null);
      // fall through and download with confirm=1
      confirmDanger = true;
    }

    while (!cancelled) {
      if (!(await waitIfPaused())) break;
      const remaining = total !== null ? total - received : Number.POSITIVE_INFINITY;
      if (remaining <= 0) break;

      abort = new AbortController();
      const headers: Record<string, string> = received > 0 ? { Range: `bytes=${received}-` } : {};
      let response: Response;
      try {
        const proxyParam = proxy ? `&proxy=${encodeURIComponent(proxy)}` : '';
        response = await fetch(
          downloadUrl(url, fileName, `${confirmDanger ? '&confirm=1' : ''}${proxyParam}`),
          {
            headers,
            signal: abort.signal,
          },
        );
      } catch (error) {
        if (cancelled) break;
        if (paused) continue; // aborted intentionally for pause
        throw error;
      }

      if (response.status === 403) {
        // Dangerous file blocked by the server.
        try {
          const payload = (await response.json()) as { danger?: DownloadDanger };
          danger = payload.danger ?? { level: 'dangerous', reason: 'Blocked for safety' };
        } catch {
          danger = { level: 'dangerous', reason: 'Blocked for safety' };
        }
        emit('blocked', null);
        // Wait for keep/cancel like the meta-probe path above.
        while (!cancelled && !keepRequested) {
          await sleep(150);
        }
        if (cancelled) {
          emit('cancelled', null);
          return;
        }
        danger = { level: 'warning', reason: 'Kept by user despite safety warning' };
        confirmDanger = true;
        continue;
      }

      if (response.status === 416) {
        // Server says the range is already satisfied: treat as complete.
        break;
      }

      if (!response.ok && response.status !== 206) {
        let message = `HTTP ${response.status}`;
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // keep status message
        }
        throw new Error(message);
      }

      if (response.status === 206) {
        const rangeTotal = parseContentRangeTotal(response.headers.get('content-range'));
        if (rangeTotal !== null) total = rangeTotal;
      }
      const headerLength = Number(response.headers.get('content-length'));
      if (response.status === 200) {
        // Server ignored the Range header: restart from scratch with the full body.
        if (received > 0) {
          chunks.length = 0;
          received = 0;
        }
        if (Number.isFinite(headerLength)) total = headerLength;
      }

      if (!response.body) {
        const buf = await response.arrayBuffer();
        if (cancelled) break;
        chunks.push(buf);
        received += buf.byteLength;
        emitProgress(true);
        break;
      }

      const reader = response.body.getReader();
      try {
        for (;;) {
          if (cancelled) {
            await reader.cancel().catch(() => {});
            break;
          }
          if (paused) {
            await reader.cancel().catch(() => {});
            abort = null;
            break; // outer loop waits in waitIfPaused and resumes with a Range request
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(value);
            received += value.byteLength;
            emitProgress();
          }
        }
      } catch (error) {
        if (cancelled || paused) {
          // intentional abort
        } else {
          throw error;
        }
      } finally {
        reader.releaseLock();
      }
      abort = null;

      if (paused) {
        emit('paused', null);
        continue;
      }
    }

    if (cancelled) {
      emit('cancelled', null);
      return;
    }

    emitProgress(true);
    const blob = new Blob(chunks);
    const objectUrl = await saveBlob(blob);
    emit('finished', null, objectUrl);
  };

  const promise = run(false).catch((error: unknown) => {
    if (cancelled) {
      emit('cancelled', null);
      return;
    }
    emit('failed', null);
    throw error;
  });

  return {
    pause: () => {
      paused = true;
      abort?.abort();
      emit('paused', null);
    },
    resume: () => {
      if (!paused) return;
      paused = false;
      emit('started', null);
    },
    cancel: () => {
      cancelled = true;
      abort?.abort();
    },
    keepDangerous: () => {
      keepRequested = true;
    },
    promise,
  };
}
