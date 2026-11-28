import { useState } from 'react';
import { Clock, ExternalLink, Search, Trash2 } from 'lucide-react';
import type { HistoryRecord } from '../types/browser';
import { formatRelativeTime } from '../utils/browserHelpers';

interface HistoryPageProps {
  history: HistoryRecord[];
  onOpenUrl: (url: string, newTab?: boolean) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
}

export function HistoryPage({
  history,
  onOpenUrl,
  onDeleteEntry,
  onClearAll,
}: HistoryPageProps) {
  const [filter, setFilter] = useState('');

  const filtered = history.filter((item) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q);
  });

  return (
    <div className="h-full overflow-y-auto" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1
              className="font-display font-bold text-2xl tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              History
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Private tabs are never recorded here
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="flex items-center h-9 rounded-lg px-3 gap-2 flex-1 sm:w-56 border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search history..."
                aria-label="Search history"
                className="flex-1 min-w-0 bg-transparent text-xs outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>

            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="h-9 px-3 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--danger-soft)',
                  color: 'var(--danger)',
                }}
              >
                Clear history
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div
            className="p-8 rounded-lg border text-center"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Clock className="w-5 h-5 mx-auto mb-2" style={{ color: 'var(--text-muted)' }} />
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              {history.length === 0 ? 'Your browsing history is empty' : 'No matching entries'}
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Sites visited in standard tabs appear here for quick access.
            </p>
          </div>
        ) : (
          <div
            className="rounded-lg border divide-y overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-[var(--bg-surface-hover)] transition-colors"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => onOpenUrl(entry.url, false)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div
                    className="text-sm font-medium truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {entry.title}
                  </div>
                  <div
                    className="text-xs truncate mt-0.5 flex items-center gap-1.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span className="font-mono-tabular truncate">{entry.url}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0 font-mono-tabular">
                      {formatRelativeTime(entry.visitedAt)}
                    </span>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenUrl(entry.url, true)}
                    title="Open in new tab"
                    aria-label={`Open ${entry.title} in new tab`}
                    className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-[var(--bg-chrome)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry.id)}
                    title="Remove from history"
                    aria-label={`Remove ${entry.title}`}
                    className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-[var(--bg-chrome)] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
