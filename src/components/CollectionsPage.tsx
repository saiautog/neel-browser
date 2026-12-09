import { useMemo, useState } from 'react';
import { Bookmark, Download, X } from 'lucide-react';
import type { CollectionItem } from '../types/browser';

interface CollectionsPageProps {
  items: CollectionItem[];
  onAddItem: (item: Omit<CollectionItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onRemoveItem: (id: string) => void;
  onOpenItem: (url: string, newTab: boolean) => void;
  onRemoveUrl: (collectionId: string, url: string) => void;
}

export function CollectionsPage({
  items,
  onAddItem,
  onRemoveItem,
  onOpenItem,
  onRemoveUrl,
}: CollectionsPageProps) {
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => !q || item.name.toLowerCase().includes(q));
  }, [items, query]);

  return (
    <div className="flex flex-col h-full w-full overflow-hidden">
      <div
        className="flex items-center gap-2 h-10 px-3 border-b shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <h2 className="flex-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          Collections
        </h2>
        {items.length > 0 && !adding && (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="w-28 bg-transparent outline-none text-xs"
            style={{ color: 'var(--text-primary)' }}
          />
        )}
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Bookmark className="w-3 h-3" />
            <span>New collection</span>
          </button>
        )}
        {adding && (
          <div className="flex-1 flex items-center gap-2">
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Collection name"
              className="flex-1 bg-transparent outline-none text-sm"
              style={{ color: 'var(--text-primary)' }}
            />
            <button
              type="button"
              onClick={() => {
                if (!newName.trim()) return;
                onAddItem({ name: newName.trim(), urls: [] });
                setAdding(false);
                setNewName('');
              }}
              className="flex items-center justify-center w-6 h-6 rounded bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-1">
        {filtered.length === 0 ? (
          <div className="text-center py-8 text-[var(--text-muted)] text-xs">
            {items.length === 0 ? (
              <>
                <Bookmark className="w-8 h-8 mx-auto mb-2" style={{ opacity: 0.4 }} />
                <p className="text-sm">No collections yet</p>
                <p className="text-xs mt-1">Save pages into collections to read later.</p>
              </>
            ) : (
              <p className="text-sm">No matching collections</p>
            )}
          </div>
        ) : (
          filtered.map((collection) => {
            const extraCount = collection.urls.length > 3 ? collection.urls.length - 3 : 0;
            return (
              <div
                key={collection.id}
                className="group flex items-center gap-3 px-3 py-3 rounded-md border cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div
                  className="flex items-center justify-center w-5 h-5 rounded shrink-0"
                  style={{ backgroundColor: 'var(--bg-surface-hover)' }}
                >
                  <Bookmark className="w-3 h-3" style={{ color: 'var(--text-muted)' }} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-sm font-medium truncate block"
                      style={{ color: 'var(--text-primary)' }}
                      title={collection.name}
                    >
                      {collection.name}
                    </span>
                    <span
                      className="text-[10px] uppercase tracking-wide shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {collection.urls.length} pages
                    </span>
                  </div>
                  <span
                    className="text-[10px] truncate block font-mono-tabular"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {collection.urls.slice(0, 3).join(', ')}
                    {extraCount > 0 ? ` +${extraCount} more` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {collection.urls.map((url) => (
                    <span key={url} className="flex items-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenItem(url, false);
                        }}
                        className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                        title={url}
                      >
                        <Download className="w-2.5 h-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveUrl(collection.id, url);
                        }}
                        className="hidden group-hover:flex items-center justify-center w-5 h-6 rounded hover:bg-[var(--danger-soft)] cursor-pointer"
                        style={{ color: 'var(--danger)' }}
                        title={`Remove ${url}`}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveItem(collection.id);
                    }}
                    className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--danger-soft)] cursor-pointer"
                    style={{ color: 'var(--danger)' }}
                    title="Delete collection"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
