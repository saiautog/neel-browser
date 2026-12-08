import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ChevronRight } from 'lucide-react';
import type { BrowserTab } from '../types/browser';
import { isInternalUrl, getHostnameLabel } from '../utils/browserHelpers';

interface TabSwitcherProps {
  open: boolean;
  onClose: () => void;
  tabs: BrowserTab[];
  activeTabId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onDuplicateTab: (tabId: string) => void;
}

export function TabSwitcher({
  open,
  onClose,
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onDuplicateTab,
}: TabSwitcherProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        getHostnameLabel(t.url).toLowerCase().includes(q) ||
        t.url.toLowerCase().includes(q),
    );
  }, [tabs, query]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const els = document.querySelectorAll('[data-ts-tab]');
      const idx = Array.from(els).indexOf(document.activeElement as HTMLElement);
      const nextIdx =
        e.key === 'ArrowDown' ? Math.min(idx + 1, els.length - 1) : Math.max(idx - 1, 0);
      (els[nextIdx] as HTMLElement)?.focus();
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const active = document.activeElement as HTMLElement | null;
      if (active?.dataset.tsAction === 'select') {
        onSelectTab(active.dataset.tsTabId!);
        onClose();
      } else if (active?.dataset.tsAction === 'close') {
        onCloseTab(active.dataset.tsTabId!);
        onClose();
      }
    }
  };

  if (!open) return null;

  return (
    <div
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-[100] flex flex-col"
      style={{
        backgroundColor: 'rgba(0,0,0,0.45)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex-1 flex flex-col min-w-0">
        <div
          className="px-6 py-4 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="relative">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 shrink-0"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tabs…"
              className="w-full pl-9 pr-3 py-2 bg-transparent outline-none text-sm"
              style={{ color: 'var(--text-primary)' }}
            />
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <p className="text-[10.5px] text-[var(--text-muted)] mt-1">
            {filtered.length} tab{filtered.length !== 1 ? 's' : ''} · Ctrl+Shift+A to open · Esc to
            close
          </p>
        </div>

        <div className="flex-1 overflow-y-auto p-1">
          {filtered.length === 0 ? (
            <div className="px-6 py-8 text-center text-[var(--text-muted)] text-sm">
              No matching tabs
            </div>
          ) : (
            filtered.map((tab) => {
              const isActive = tab.id === activeTabId;
              const isWeb = !isInternalUrl(tab.url);
              const hostname = getHostnameLabel(tab.url);
              return (
                <div
                  key={tab.id}
                  data-ts-tab={tab.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    onSelectTab(tab.id);
                    onClose();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onClose();
                    onDuplicateTab(tab.id);
                  }}
                  className={`flex items-center gap-3 px-4 py-3 rounded-md border cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-[var(--accent-soft)] border border-[var(--accent)]'
                      : 'border-transparent hover:bg-[var(--bg-surface-hover)]'
                  }`}
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: isActive ? 'var(--accent-text)' : 'transparent' }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="text-sm font-medium truncate"
                        style={{ color: 'var(--text-primary)' }}
                        title={tab.title || 'New Tab'}
                      >
                        {tab.title || 'New Tab'}
                      </span>
                      {isActive && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: 'var(--accent-text)' }}
                        />
                      )}
                    </div>
                    {isWeb && (
                      <span
                        className="text-[10px] truncate font-mono-tabular"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {hostname || tab.url}
                      </span>
                    )}
                    {!isWeb && (
                      <span
                        className="text-[10px] uppercase tracking-wide shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        internal
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      data-ts-action="select"
                      data-ts-tab-id={tab.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTab(tab.id);
                        onClose();
                      }}
                      className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <ChevronRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      data-ts-action="close"
                      data-ts-tab-id={tab.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--danger-soft)] cursor-pointer"
                      style={{ color: 'var(--danger)' }}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
