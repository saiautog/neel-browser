import { useCallback, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import type { SearchEngineId } from '../types/browser';
import { SEARCH_ENGINES } from '../utils/browserHelpers';

interface SearchSelectionMenuProps {
  open: boolean;
  text: string;
  x: number;
  y: number;
  searchEngine: SearchEngineId;
  onSearch: (query: string) => void;
  onClose: () => void;
}

export function SearchSelectionMenu({
  open,
  text,
  x,
  y,
  searchEngine,
  onSearch,
  onClose,
}: SearchSelectionMenuProps) {
  const engine = SEARCH_ENGINES.find((e) => e.id === searchEngine) ?? SEARCH_ENGINES[0];
  const searchUrl = engine.buildUrl(encodeURIComponent(text));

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
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="absolute top-0 left-0 w-full h-full"
        style={{
          left: Math.max(8, Math.min(x, window.innerWidth - 240)),
          top: Math.max(8, Math.min(y, window.innerHeight - 160)),
        }}
      >
        <div
          className="bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg shadow-2xl p-2 w-72 z-50"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex items-center gap-2 px-3 py-2 border-b shrink-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <span
              className="flex-1 text-sm font-medium truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              Search for
            </span>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center justify-center w-5 h-5 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="px-2 py-1">
            <span className="block text-[10px] uppercase tracking-wide text-[var(--text-muted)] mb-1">
              "{text}"
            </span>
            <button
              type="button"
              onClick={() => {
                onSearch(text);
                onClose();
              }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="text-sm font-medium">{engine.label}</span>
              <span className="text-[10px] text-[var(--text-muted)] font-mono-tabular">
                {searchUrl.length > 60 ? searchUrl.slice(0, 57) + '…' : searchUrl}
              </span>
            </button>
          </div>
          <div
            className="px-3 py-2 border-t shrink-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <p className="text-[10px] text-[var(--text-muted)] text-center">Press Esc to close</p>
          </div>
        </div>
      </div>
    </div>
  );
}
