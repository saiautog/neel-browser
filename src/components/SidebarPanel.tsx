import { useCallback, useEffect, useState } from 'react';
import { Bookmark, Clock, Download, X } from 'lucide-react';
import type { BookmarkItem, DownloadItem, HistoryRecord } from '../types/browser';
import { getHostnameLabel, formatRelativeTime } from '../utils/browserHelpers';

interface SidebarPanelProps {
  open: boolean;
  onClose: () => void;
  bookmarks: BookmarkItem[];
  history: HistoryRecord[];
  downloads: DownloadItem[];
  onOpenBookmark: (url: string) => void;
  onOpenHistory: (url: string) => void;
  onOpenDownload: (item: DownloadItem) => void;
  onDeleteHistory: (id: string) => void;
}

export function SidebarPanel({
  open,
  onClose,
  bookmarks,
  history,
  downloads,
  onOpenBookmark,
  onOpenHistory,
  onOpenDownload,
  onDeleteHistory,
}: SidebarPanelProps) {
  const [activeSection, setActiveSection] = useState<'bookmarks' | 'history' | 'downloads'>(
    'bookmarks',
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    },
    [onClose],
  );

  useEffect(() => {
    if (open) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, handleKeyDown]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex"
      style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="flex flex-col h-full w-[320px] max-w-full"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderRight: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between h-10 px-3 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2 className="text-sm font-semibold">Quick Access</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center w-5 h-5 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="w-3 h-3" />
          </button>
        </div>

        {/* Section tabs */}
        <div className="flex border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
          {(['bookmarks', 'history', 'downloads'] as const).map((section) => (
            <button
              key={section}
              type="button"
              onClick={() => setActiveSection(section)}
              className={`flex-1 py-2 text-[11px] font-medium transition-colors border-b-2 ${
                activeSection === section
                  ? 'border-[var(--accent)] text-[var(--accent-text)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {section === 'bookmarks'
                ? 'Bookmarks'
                : section === 'history'
                  ? 'History'
                  : 'Downloads'}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-2">
          {activeSection === 'bookmarks' && (
            <div className="space-y-1">
              {bookmarks.length === 0 ? (
                <div className="text-center py-8 text-[var(--text-muted)] text-xs">
                  <Bookmark className="w-6 h-6 mx-auto mb-1" style={{ opacity: 0.4 }} />
                  <p>No bookmarks yet</p>
                </div>
              ) : (
                bookmarks.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer group"
                    onClick={() => onOpenBookmark(item.url)}
                  >
                    <span
                      className="w-5 h-5 rounded shrink-0 flex items-center justify-center text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface-hover)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      <Bookmark className="w-2.5 h-2.5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <span
                        className="text-sm truncate block"
                        style={{ color: 'var(--text-primary)' }}
                        title={item.title}
                      >
                        {item.title}
                      </span>
                      <span
                        className="text-[10px] truncate block font-mono-tabular"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {getHostnameLabel(item.url)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeSection === 'history' && (
            <div className="space-y-1">
              {history.length === 0 ? (
                <div className="text-center py-8 text-[var(--text-muted)] text-xs">
                  <Clock className="w-6 h-6 mx-auto mb-1" style={{ opacity: 0.4 }} />
                  <p>No history yet</p>
                </div>
              ) : (
                history.slice(0, 50).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer group"
                    onClick={() => onOpenHistory(item.url)}
                  >
                    <span
                      className="w-5 h-5 rounded shrink-0 flex items-center justify-center text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface-hover)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      <Clock className="w-2.5 h-2.5" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <span
                        className="text-sm truncate block"
                        style={{ color: 'var(--text-primary)' }}
                        title={item.title}
                      >
                        {item.title}
                      </span>
                      <span
                        className="text-[10px] truncate block font-mono-tabular"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {getHostnameLabel(item.url)}
                      </span>
                      <span
                        className="text-[9px] block font-mono-tabular"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {formatRelativeTime(item.visitedAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteHistory(item.id);
                      }}
                      className="w-5 h-5 rounded-md flex items-center justify-center hover:bg-[var(--danger-soft)] cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity"
                      style={{ color: 'var(--danger)' }}
                      title="Remove from history"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {activeSection === 'downloads' && (
            <div className="space-y-1">
              {downloads.length === 0 ? (
                <div className="text-center py-8 text-[var(--text-muted)] text-xs">
                  <Download className="w-6 h-6 mx-auto mb-1" style={{ opacity: 0.4 }} />
                  <p>No downloads yet</p>
                </div>
              ) : (
                downloads
                  .slice()
                  .sort((a, b) => b.startedAt - a.startedAt)
                  .slice(0, 30)
                  .map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-2.5 p-2 rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer group"
                      onClick={() => onOpenDownload(item)}
                    >
                      <span
                        className="w-5 h-5 rounded shrink-0 flex items-center justify-center text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface-hover)',
                          color: 'var(--accent-text)',
                        }}
                      >
                        <Download className="w-2.5 h-2.5" />
                      </span>
                      <div className="flex-1 min-w-0">
                        <span
                          className="text-sm truncate block"
                          style={{ color: 'var(--text-primary)' }}
                          title={item.fileName}
                        >
                          {item.fileName}
                        </span>
                        <span
                          className="text-[10px] truncate block font-mono-tabular"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {item.status}
                        </span>
                      </div>
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
