import { useMemo, useState } from 'react';
import { Download, FolderOpen, Search, Trash2 } from 'lucide-react';
import type { DownloadItem } from '../types/browser';
import { getHostnameLabel } from '../utils/browserHelpers';
import { DownloadItemControls } from './DownloadItemControls';
import { downloadStatusMeta } from '../utils/downloadStatus';

interface DownloadsPageProps {
  downloads: DownloadItem[];
  nativeMode: boolean;
  downloadsSupported?: boolean;
  downloadFolder?: string | null;
  onOpenDownload: (item: DownloadItem) => void;
  onRevealDownload: (item: DownloadItem) => void;
  onClearDownloads: () => void;
  onPickDownloadFolder?: () => void;
  onPauseDownload: (item: DownloadItem) => void;
  onResumeDownload: (item: DownloadItem) => void;
  onCancelDownload: (item: DownloadItem) => void;
  onKeepDownload: (item: DownloadItem) => void;
  onDiscardDownload: (item: DownloadItem) => void;
  onChooseDownloadPath: (item: DownloadItem) => void;
}

export function DownloadsPage({
  downloads,
  nativeMode,
  downloadsSupported = true,
  downloadFolder,
  onOpenDownload,
  onRevealDownload,
  onClearDownloads,
  onPickDownloadFolder,
  onPauseDownload,
  onResumeDownload,
  onCancelDownload,
  onKeepDownload,
  onDiscardDownload,
  onChooseDownloadPath,
}: DownloadsPageProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return downloads;
    return downloads.filter((item) => {
      const source = item.url ? getHostnameLabel(item.url) : '';
      return `${item.fileName} ${source} ${item.path ?? ''} ${item.url ?? ''}`
        .toLowerCase()
        .includes(normalized);
    });
  }, [downloads, query]);

  const activeCount = downloads.filter(
    (item) => item.status === 'started' || item.status === 'paused',
  ).length;
  const completedCount = downloads.filter((item) => item.status === 'finished').length;
  const failedCount = downloads.filter(
    (item) => item.status === 'failed' || item.status === 'blocked',
  ).length;

  return (
    <div className="h-full overflow-y-auto" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center"
                style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
              >
                <Download className="w-4 h-4" />
              </div>
              <div>
                <h1
                  className="font-display font-semibold text-xl"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Downloads
                </h1>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {downloads.length === 0
                    ? 'Files you download will be listed here.'
                    : `${completedCount} completed · ${activeCount} active · ${failedCount} failed/blocked`}
                </p>
              </div>
            </div>
          </div>
          {downloads.length > 0 && (
            <button
              type="button"
              onClick={onClearDownloads}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border text-xs font-medium cursor-pointer hover:bg-[var(--bg-surface-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear history</span>
            </button>
          )}
        </div>

        {nativeMode && onPickDownloadFolder && (
          <div
            className="mb-4 flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="min-w-0">
              <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                Download folder
              </p>
              <p
                className="text-[11px] truncate font-mono-tabular"
                title={downloadFolder ?? ''}
                style={{ color: 'var(--text-secondary)' }}
              >
                {downloadFolder ?? 'System Downloads'}
              </p>
            </div>
            <button
              type="button"
              onClick={onPickDownloadFolder}
              className="shrink-0 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer hover:bg-[var(--bg-surface-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Change</span>
            </button>
          </div>
        )}

        {nativeMode && !downloadsSupported && (
          <div
            className="mb-5 px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            Native download tracking is not available on this platform. Downloads started from web
            pages may not appear here.
          </div>
        )}

        {downloads.length > 0 && (
          <div className="relative mb-5">
            <Search
              className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search downloads"
              aria-label="Search downloads"
              className="w-full h-9 pl-9 pr-3 rounded-md border text-xs outline-none focus:ring-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        )}

        {downloads.length === 0 ? (
          <div
            className="rounded-lg border px-6 py-14 text-center"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <Download className="w-8 h-8 mx-auto mb-3" style={{ color: 'var(--text-muted)' }} />
            <h2
              className="font-display font-semibold text-sm"
              style={{ color: 'var(--text-primary)' }}
            >
              No downloads yet
            </h2>
            <p className="text-xs mt-1 max-w-sm mx-auto" style={{ color: 'var(--text-muted)' }}>
              When you download a file, it will appear here with live progress and actions to open,
              pause, or cancel it.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div
            className="rounded-lg border px-6 py-10 text-center text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            No downloads match “{query}”.
          </div>
        ) : (
          <div
            className="rounded-lg border overflow-hidden"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            {filtered.map((item) => {
              const meta = downloadStatusMeta(item);
              const StatusIcon = meta.icon;
              return (
                <div
                  key={item.id}
                  className="flex items-start gap-3 px-4 py-4 border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div
                    className="w-8 h-8 rounded-md flex items-center justify-center shrink-0 mt-0.5"
                    style={{ backgroundColor: 'var(--bg-surface-hover)', color: meta.color }}
                  >
                    <StatusIcon
                      className={`w-4 h-4 ${item.status === 'started' ? 'animate-spin' : ''}`}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p
                      className="text-sm font-medium truncate font-mono-tabular"
                      title={item.fileName}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {item.fileName}
                    </p>
                    <DownloadItemControls
                      item={item}
                      nativeMode={nativeMode}
                      onOpen={onOpenDownload}
                      onReveal={onRevealDownload}
                      onPause={onPauseDownload}
                      onResume={onResumeDownload}
                      onCancel={onCancelDownload}
                      onKeep={onKeepDownload}
                      onDiscard={onDiscardDownload}
                      onChoosePath={onChooseDownloadPath}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!nativeMode && downloads.length > 0 && (
          <p className="mt-3 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
            Open file and Show in folder require the native desktop app. In web mode, use Open
            source to download again from the original site.
          </p>
        )}
      </div>
    </div>
  );
}
