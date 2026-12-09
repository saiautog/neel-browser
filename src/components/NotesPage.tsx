import { useMemo, useState } from 'react';
import { Plus, StickyNote, X } from 'lucide-react';
import type { NoteItem } from '../types/browser';

interface NotesPageProps {
  items: NoteItem[];
  onAddItem: (item: Omit<NoteItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onRemoveItem: (id: string) => void;
  onUpdateItem: (id: string, patch: Partial<NoteItem>) => void;
}

export function NotesPage({ items, onAddItem, onRemoveItem, onUpdateItem }: NotesPageProps) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        !q || item.title.toLowerCase().includes(q) || item.content.toLowerCase().includes(q),
    );
  }, [items, query]);

  return (
    <div className="flex flex-col h-full w-full overflow-hidden">
      <div
        className="flex items-center gap-2 h-10 px-3 border-b shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <h2 className="flex-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          Notes
        </h2>
        {items.length > 0 && (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="w-28 bg-transparent outline-none text-xs"
            style={{ color: 'var(--text-primary)' }}
          />
        )}
        <button
          type="button"
          onClick={() => {
            const title = prompt('Note title:');
            if (!title) return;
            onAddItem({ title, content: '' });
          }}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <Plus className="w-3 h-3" />
          <span>New note</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-1">
        {filtered.length === 0 ? (
          <div className="text-center py-12 text-[var(--text-muted)]">
            <p className="text-sm">No notes yet</p>
            <p className="text-xs mt-1">Create a note to jot down ideas.</p>
          </div>
        ) : (
          filtered.map((note) => {
            const isEditing = editing === note.id;
            return (
              <div
                key={note.id}
                className="flex flex-col gap-2 p-3 rounded-md border cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{ borderColor: 'var(--border-subtle)' }}
                onClick={() => {
                  if (isEditing) return;
                  setEditing(note.id);
                  setEditTitle(note.title);
                }}
              >
                <div className="flex items-center gap-3 px-3 py-2 rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer">
                  <span
                    className="w-5 h-5 rounded shrink-0 flex items-center justify-center text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface-hover)',
                      color: 'var(--accent-text)',
                    }}
                  >
                    <StickyNote className="w-2.5 h-2.5" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <span
                      className="text-sm font-medium truncate block"
                      style={{ color: 'var(--text-primary)' }}
                      title={note.title}
                    >
                      {note.title}
                    </span>
                    <span
                      className="text-[10px] truncate block font-mono-tabular"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {note.content.length} chars
                    </span>
                  </div>
                </div>
                <div className="px-3 pb-2">
                  {isEditing ? (
                    <input
                      autoFocus
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      onBlur={() => {
                        onUpdateItem(note.id, { title: editTitle });
                        setEditing(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          (e.target as HTMLInputElement).blur();
                        }
                      }}
                      className="w-full bg-transparent outline-none text-sm font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    />
                  ) : (
                    <div
                      className="text-sm text-[var(--text-primary)] truncate"
                      title={note.content}
                    >
                      {note.content || '(empty)'}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveItem(note.id);
                    }}
                    className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--danger-soft)] cursor-pointer"
                    style={{ color: 'var(--danger)' }}
                    title="Delete note"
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
