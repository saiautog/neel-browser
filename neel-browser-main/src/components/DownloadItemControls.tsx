import {
  AlertTriangle,
  Download,
  ExternalLink,
  File,
  FolderOpen,
  Pause,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { DownloadItem } from '../types/browser';
import {
  downloadProgressPercent,
  formatBytes,
  formatDownloadSpeed,
  formatRelativeTime,
  getHostnameLabel,
} from '../utils/browserHelpers';
import { downloadStatusMeta } from '../utils/downloadStatus';

interface DownloadItemControlsProps {
  item: DownloadItem;
  nativeMode: boolean;
  compact?: boolean;
  onOpen: (item: DownloadItem) => void;
  onReveal: (item: DownloadItem) => void;
  onPause: (item: DownloadItem) => void;
  onResume: (item: DownloadItem) => void;
  onCancel: (item: DownloadItem) => void;
  onKeep: (item: DownloadItem) => void;
  onDiscard: (item: DownloadItem) => void;
  onChoosePath: (item: DownloadItem) => void;
}

/**
 * Status line, progress bar, danger banner and action buttons for one
 * download entry. Shared by the toolbar popover and the downloads page.
 */
export function DownloadItemControls({
  item,
  nativeMode,
  compact = false,
  onOpen,
  onReveal,
  onPause,
  onResume,
  onCancel,
  onKeep,
  onDiscard,
  onChoosePath,
}: DownloadItemControlsProps) {
  const meta = downloadStatusMeta(item);
  const source = item.url ? getHostnameLabel(item.url) : '';
  const percent = downloadProgressPercent(item);
  const isActive = item.status === 'started' || item.status === 'paused';
  const awaitingPath = item.awaitingPath && item.status === 'started';
  // Blob URLs are page-scoped and meaningless to show; prefer the source URL.
  const locationLine = nativeMode
    ? (item.path ?? item.url ?? 'Preparing file...')
    : (item.url ?? 'Preparing file...');

  const textSize = compact ? 'text-[10.5px]' : 'text-[11px]';
  const btnClass = compact
    ? 'inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 hover:underline'
    : 'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 hover:bg-[var(--bg-surface-hover)]';
  const btnStyle = compact ? undefined : { borderColor: 'var(--border-subtle)' };

  return (
    <>
      <div
        className={`flex items-center gap-1.5 mt-0.5 ${textSize}`}
        style={{ color: 'var(--text-muted)' }}
      >
        <span style={{ color: meta.color }}>{meta.label}</span>
        <span>·</span>
        <span>{formatRelativeTime(item.startedAt)}</span>
        {source && (
          <>
            <span>·</span>
            <span className="truncate">{source}</span>
          </>
        )}
        {item.isPrivate && (
          <span
            className="text-[9px] px-1 py-0.5 rounded shrink-0 font-medium"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
          >
            Private
          </span>
        )}
      </div>

      {isActive && (
        <div className="mt-1.5">
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{ backgroundColor: 'var(--bg-surface-hover)' }}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent ?? undefined}
            aria-label={`Download progress for ${item.fileName}`}
          >
            <div
              className="h-full rounded-full transition-all duration-200"
              style={{
                width: `${percent ?? 35}%`,
                backgroundColor: item.status === 'paused' ? 'var(--text-muted)' : 'var(--accent)',
                opacity: percent === null && item.status === 'started' ? 0.6 : 1,
              }}
            />
          </div>
          <div
            className={`flex items-center gap-2 mt-1 ${textSize}`}
            style={{ color: 'var(--text-muted)' }}
          >
            <span className="font-mono-tabular">
              {formatBytes(item.receivedBytes)}
              {item.totalBytes !== null ? ` / ${formatBytes(item.totalBytes)}` : ''}
            </span>
            {percent !== null && <span className="font-mono-tabular">{percent}%</span>}
            {item.status === 'started' && item.speedBytesPerSec !== null && (
              <span className="font-mono-tabular">
                {formatDownloadSpeed(item.speedBytesPerSec)}
              </span>
            )}
            {item.status === 'paused' && <span>Paused</span>}
          </div>
        </div>
      )}

      {item.danger && (
        <div
          className={`flex items-start gap-1.5 mt-1.5 ${textSize} rounded px-1.5 py-1`}
          style={{
            color: item.danger.level === 'dangerous' ? 'var(--danger)' : 'var(--amber, #d97706)',
            backgroundColor:
              item.danger.level === 'dangerous' ? 'var(--danger-soft)' : 'var(--accent-soft)',
          }}
        >
          <AlertTriangle className="w-3 h-3 shrink-0 mt-px" />
          <span className="leading-snug">{item.danger.reason}</span>
        </div>
      )}

      <p
        className={`mt-1 ${compact ? 'text-[10px]' : 'text-[10.5px]'} truncate font-mono-tabular`}
        title={locationLine}
        style={{ color: 'var(--text-muted)' }}
      >
        {locationLine}
      </p>

      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${compact ? 'mt-1.5' : 'mt-2'}`}>
        {item.status === 'started' && (
          <button
            type="button"
            onClick={() => onPause(item)}
            className={btnClass}
            style={{ color: 'var(--text-secondary)', ...btnStyle }}
          >
            <Pause className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
            <span>Pause</span>
          </button>
        )}
        {item.status === 'paused' && (
          <button
            type="button"
            onClick={() => onResume(item)}
            className={btnClass}
            style={{ color: 'var(--accent-text)', ...btnStyle }}
          >
            <Play className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
            <span>Resume</span>
          </button>
        )}
        {isActive && (
          <button
            type="button"
            onClick={() => onCancel(item)}
            className={btnClass}
            style={{ color: 'var(--danger)', ...btnStyle }}
          >
            <X className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
            <span>Cancel</span>
          </button>
        )}
        {item.status === 'blocked' && (
          <>
            <button
              type="button"
              onClick={() => onKeep(item)}
              className={btnClass}
              style={{ color: 'var(--accent-text)', ...btnStyle }}
            >
              <Download className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
              <span>Keep anyway</span>
            </button>
            <button
              type="button"
              onClick={() => onDiscard(item)}
              className={btnClass}
              style={{ color: 'var(--danger)', ...btnStyle }}
            >
              <Trash2 className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
              <span>Discard</span>
            </button>
          </>
        )}
        {awaitingPath && (
          <button
            type="button"
            onClick={() => onChoosePath(item)}
            className={btnClass}
            style={{ color: 'var(--accent-text)', ...btnStyle }}
          >
            <FolderOpen className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
            <span>Choose where to save</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpen(item)}
          disabled={isActive}
          className={btnClass}
          style={{
            color: item.path && nativeMode ? 'var(--accent-text)' : 'var(--text-secondary)',
            ...btnStyle,
          }}
        >
          {item.path && nativeMode ? (
            <File className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          ) : (
            <ExternalLink className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
          )}
          <span>{item.path && nativeMode ? 'Open file' : 'Open source'}</span>
        </button>
        {item.path && nativeMode && (
          <button
            type="button"
            onClick={() => onReveal(item)}
            className={btnClass}
            style={{ color: 'var(--text-secondary)', ...btnStyle }}
          >
            <FolderOpen className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
            <span>Show in folder</span>
          </button>
        )}
      </div>
    </>
  );
}
