import { useEffect, useRef, useState } from 'react';
import { Search, ChevronRight } from 'lucide-react';

interface QuickCommandsProps {
  open: boolean;
  onClose: () => void;
  commands: Array<{ name: string; desc: string; action: () => void }>;
}

export function QuickCommands({ open, onClose, commands }: QuickCommandsProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  if (!open) return null;

  const filtered = commands.filter(
    (c) =>
      c.name.toLowerCase().includes(query.toLowerCase()) ||
      c.desc.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col"
      style={{ backgroundColor: 'rgba(0,0,0,0.45)' }}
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
              placeholder="Quick commands…"
              className="w-full pl-9 pr-3 py-2 bg-transparent outline-none text-sm"
              style={{ color: 'var(--text-primary)' }}
            />
          </div>
          <p className="text-[10.5px] text-[var(--text-muted)] mt-1">
            Ctrl+E to open · Esc to close
          </p>
        </div>
        <div className="flex-1 overflow-y-auto p-1">
          {filtered.length === 0 ? (
            <div className="px-6 py-8 text-center text-[var(--text-muted)] text-sm">
              No matching commands
            </div>
          ) : (
            filtered.map((cmd) => (
              <div
                key={cmd.name}
                className="flex items-center gap-3 px-4 py-3 rounded-md border cursor-pointer transition-colors hover:bg-[var(--bg-surface-hover)]"
                style={{ borderColor: 'var(--border-subtle)' }}
                onClick={() => {
                  cmd.action();
                  onClose();
                }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--accent-text)' }}
                />
                <div className="flex-1 min-w-0">
                  <span
                    className="text-sm font-medium truncate"
                    style={{ color: 'var(--text-primary)' }}
                    title={cmd.name}
                  >
                    {cmd.name}
                  </span>
                  <span
                    className="text-[10px] truncate font-mono-tabular"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {cmd.desc}
                  </span>
                </div>
                <ChevronRight
                  className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                  style={{ color: 'var(--text-muted)' }}
                />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
