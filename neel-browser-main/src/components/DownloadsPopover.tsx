import { Download, X } from 'lucide-react';
import type { DownloadItem } from '../types/browser';
import { DownloadItemControls } from './DownloadItemControls';
import { downloadStatusMeta } from '../utils/downloadStatus';
import { Trash2 } from 'lucide-react';

interface DownloadsPopoverProps {
  downloads: DownloadItem[];
  nativeMode: boolean;
  downloadsSupported?: boolean;
  onOpenDownload: (item: DownloadItem) => void;
  onRevealDownload: (item: DownloadItem) => void;
  onClearDownloads: () => void;
  onOpenDownloadsPage: () => void;
  onPauseDownload: (item: DownloadItem) => void;
  onResumeDownload: (item: DownloadItem) => void;
  onCancelDownload: (item: DownloadItem) => void;
  onKeepDownload: (item: DownloadItem) => void;
  onDiscardDownload: (item: DownloadItem) => void;
  onChooseDownloadPath: (item: DownloadItem) => void;
  onClose: () => void;
}

export function DownloadsPopover({
  downloads,
  nativeMode,
  downloadsSupported = true,
  onOpenDownload,
  onRevealDownload,
  onClearDownloads,
  onOpenDownloadsPage,
  onPauseDownload,
  onResumeDownload,
  onCancelDownload,
  onKeepDownload,
  onDiscardDownload,
  onChooseDownloadPath,
  onClose,
}: DownloadsPopoverProps) {
  const activeCount = downloads.filter(
    (item) => item.status === 'started' || item.status === 'paused',
  ).length;
  const trackingUnavailable = nativeMode && !downloadsSupported;

  return (
    <div
      role="dialog"
      aria-label="Downloads"
      className="absolute right-3 top-[50px] w-[420px] max-w-[calc(100vw-24px)] rounded-lg border shadow-xl z-50 overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div
        className="flex items-center justify-between px-4 py-3 border-b"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Download className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
          <div className="min-w-0">
            <h2
              className="font-display font-semibold text-sm"
              style={{ color: 'var(--text-primary)' }}
            >
              Downloads
            </h2>
            <p className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
              {activeCount > 0
                ? `${activeCount} active · ${downloads.length} total`
                : `${downloads.length} ${downloads.length === 1 ? 'item' : 'items'}`}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close"
          aria-label="Close downloads"
          className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {downloads.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <Download className="w-6 h-6 mx-auto mb-2" style={{ color: 'var(--text-muted)' }} />
          <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            No downloads yet
          </p>
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
            {trackingUnavailable
              ? 'Native download tracking is not available on this platform.'
              : 'Download links from web pages will appear here.'}
          </p>
        </div>
      ) : (
        <div className="max-h-[360px] overflow-y-auto">
          {downloads.map((item) => {
            const meta = downloadStatusMeta(item);
            const StatusIcon = meta.icon;
            return (
              <div
                key={item.id}
                className="flex items-start gap-3 px-4 py-3 border-b last:border-b-0"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5"
                  style={{ backgroundColor: meta.background, color: meta.color }}
                >
                  <StatusIcon
                    className={`w-3.5 h-3.5 ${item.status === 'started' ? 'animate-spin' : ''}`}
                  />
                </div>

                <div className="flex-1 min-w-0">
                  <p
                    className="text-xs font-medium truncate font-mono-tabular"
                    title={item.fileName}
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {item.fileName}
                  </p>
                  <DownloadItemControls
                    item={item}
                    nativeMode={nativeMode}
                    compact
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

      <div
        className="flex items-center justify-between gap-2 px-4 py-2.5 border-t"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <button
          type="button"
          onClick={onOpenDownloadsPage}
          className="text-[11px] font-medium cursor-pointer hover:underline"
          style={{ color: 'var(--accent-text)' }}
        >
          View all downloads
        </button>
        <button
          type="button"
          onClick={onClearDownloads}
          disabled={downloads.length === 0}
          className="inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 hover:underline"
          style={{ color: 'var(--text-muted)' }}
        >
          <Trash2 className="w-3 h-3" />
          <span>Clear history</span>
        </button>
      </div>
    </div>
  );
}
