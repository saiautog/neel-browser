import { useState } from 'react';
import type { FormEvent } from 'react';
import { Bookmark, ExternalLink, Plus, Search, Trash2 } from 'lucide-react';
import type { BookmarkItem } from '../types/browser';
import { formatRelativeTime, getHostnameLabel } from '../utils/browserHelpers';

interface BookmarksPageProps {
  bookmarks: BookmarkItem[];
  onOpenUrl: (url: string, newTab?: boolean) => void;
  onAddBookmark: (title: string, url: string) => void;
  onDeleteBookmark: (id: string) => void;
}

export function BookmarksPage({
  bookmarks,
  onOpenUrl,
  onAddBookmark,
  onDeleteBookmark,
}: BookmarksPageProps) {
  const [filter, setFilter] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [urlInput, setUrlInput] = useState('');

  const filtered = bookmarks.filter((b) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q);
  });

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    const rawUrl = urlInput.trim();
    if (!rawUrl) return;
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const title = titleInput.trim() || getHostnameLabel(normalized) || normalized;
    onAddBookmark(title, normalized);
    setTitleInput('');
    setUrlInput('');
  };

  return (
    <div className="h-full overflow-y-auto" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1
              className="font-display font-bold text-2xl tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              Bookmarks
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              {bookmarks.length} saved locally in your browser
            </p>
          </div>

          <div
            className="flex items-center h-9 rounded-lg px-3 gap-2 w-full sm:w-64 border"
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
              placeholder="Filter bookmarks..."
              aria-label="Filter bookmarks"
              className="flex-1 min-w-0 bg-transparent text-xs outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
        </div>

        {/* Add Bookmark Bar */}
        <form
          onSubmit={handleAdd}
          className="flex flex-col sm:flex-row gap-2 mb-6 p-3 rounded-lg border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Title"
            aria-label="Bookmark title"
            className="h-8 px-2.5 rounded-md border text-xs outline-none sm:w-44"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com"
            aria-label="Bookmark URL"
            className="h-8 px-2.5 rounded-md border text-xs outline-none flex-1 font-mono-tabular"
            style={{
              backgroundColor: 'var(--bg-chrome)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </form>

        {/* Bookmarks List */}
        {filtered.length === 0 ? (
          <div
            className="p-8 rounded-lg border text-center"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Bookmark
              className="w-5 h-5 mx-auto mb-2"
              style={{ color: 'var(--text-muted)' }}
            />
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              {bookmarks.length === 0 ? 'No bookmarks yet' : 'No matching bookmarks'}
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Click the star in the address bar on any page or add one above.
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
            {filtered.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-[var(--bg-surface-hover)] transition-colors"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <button
                  type="button"
                  onClick={() => onOpenUrl(item.url, false)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div
                    className="text-sm font-medium truncate"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {item.title}
                  </div>
                  <div
                    className="text-xs truncate mt-0.5 flex items-center gap-1.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span className="font-mono-tabular truncate">{item.url}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenUrl(item.url, true)}
                    title="Open in new tab"
                    aria-label={`Open ${item.title} in new tab`}
                    className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-[var(--bg-chrome)] cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBookmark(item.id)}
                    title="Delete bookmark"
                    aria-label={`Delete ${item.title}`}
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
