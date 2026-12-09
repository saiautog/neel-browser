import { useMemo, useState } from 'react';
import { Bookmark, Clock, Check, X, EyeOff, ChevronRight } from 'lucide-react';
import type { ReadingListItem } from '../types/browser';
import { getHostnameLabel } from '../utils/browserHelpers';

interface ReadingListPageProps {
  items: ReadingListItem[];
  onAddItem: (item: Omit<ReadingListItem, 'id' | 'addedAt' | 'isRead'>) => void;
  onRemoveItem: (id: string) => void;
  onToggleRead: (id: string) => void;
  onOpenItem: (item: ReadingListItem, newTab: boolean) => void;
  onClearRead: () => void;
}

export function ReadingListPage({
  items,
  onAddItem: _onAddItem,
  onRemoveItem,
  onToggleRead,
  onOpenItem,
  onClearRead,
}: ReadingListPageProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      const matchesFilter =
        filter === 'all' ? true : filter === 'unread' ? !item.isRead : item.isRead;
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        getHostnameLabel(item.url).toLowerCase().includes(q);
      return matchesFilter && matchesQuery;
    });
  }, [items, query, filter]);

  const unreadCount = items.filter((i) => !i.isRead).length;

  const filterClass = (f: string) =>
    filter === f
      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]';

  return (
    <div className="flex flex-col h-full w-full overflow-hidden">
      <div className="flex items-center gap-2 h-10 px-3 border-b shrink-0">
        <h2 className="text-sm font-semibold">Reading list</h2>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onClearRead}
            disabled={items.filter((i) => i.isRead).length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
            title="Clear read items"
          >
            <X className="w-3 h-3" />
            <span>Clear read</span>
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 px-3 py-2 shrink-0">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search reading list..."
          className="flex-1 bg-transparent outline-none text-sm"
        />
        <div className="flex items-center gap-1">
          {(['all', 'unread', 'read'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-2.5 py-1 rounded text-[10px] font-medium transition-colors ${filterClass(f)}`}
            >
              {f === 'all' ? 'All' : f === 'unread' ? 'Unread' : 'Read'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-1">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-[var(--text-muted)]">
            {items.length === 0 ? (
              <>
                <Clock className="w-8 h-8 mx-auto mb-2" />
                <p className="text-sm">No saved pages yet</p>
                <p className="text-xs mt-1">Save pages from the Browser menu to read later.</p>
              </>
            ) : (
              <>
                <EyeOff className="w-8 h-8 mx-auto mb-2" />
                <p className="text-sm">No matching items</p>
              </>
            )}
          </div>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-3 px-3 py-3 rounded-md border cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
              onClick={() => onOpenItem(item, false)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onOpenItem(item, true);
                }
              }}
            >
              <div className="flex items-center justify-center w-5 h-5 rounded shrink-0">
                {item.isRead ? <Check className="w-3 h-3" /> : <Bookmark className="w-3 h-3" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-medium truncate" title={item.title}>
                    {item.title}
                  </span>
                  {!item.isRead && <span className="w-1.5 h-1.5 rounded-full shrink-0" />}
                </div>
                <span className="text-[10px] truncate font-mono-tabular">
                  {getHostnameLabel(item.url)}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleRead(item.id);
                  }}
                  className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  {item.isRead ? (
                    <ChevronRight className="w-3 h-3" />
                  ) : (
                    <Clock className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveItem(item.id);
                  }}
                  className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--danger-soft)] cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
