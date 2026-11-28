import { useEffect, useRef } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { SearchEngineId } from '../types/browser';
import { getSearchEngineOption, SEARCH_ENGINES } from '../utils/browserHelpers';
import { SearchEngineLogo } from './SearchEngineLogo';

interface SearchEnginePickerProps {
  value: SearchEngineId;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (engine: SearchEngineId) => void;
  variant: 'toolbar' | 'newtab';
  manageOutsideClick?: boolean;
}

const GROUPS: { key: 'privacy' | 'general' | 'specialized'; label: string }[] = [
  { key: 'privacy', label: 'Privacy-First' },
  { key: 'general', label: 'General Web' },
  { key: 'specialized', label: 'Knowledge & Media' },
];

export function SearchEnginePicker({
  value,
  open,
  onOpenChange,
  onChange,
  variant,
  manageOutsideClick = false,
}: SearchEnginePickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const current = getSearchEngineOption(value);

  useEffect(() => {
    if (!manageOutsideClick || !open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onOpenChange(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [manageOutsideClick, open, onOpenChange]);

  const isNewTab = variant === 'newtab';

  return (
    <div ref={containerRef} className="relative flex items-center gap-0.5 shrink-0">
      {/* Subtle hairline separator inside the search bar */}
      <span
        aria-hidden="true"
        className={isNewTab ? 'h-4 w-px mr-1 shrink-0' : 'h-3.5 w-px mr-0.5 shrink-0'}
        style={{ backgroundColor: 'var(--border-subtle)' }}
      />

      {/* Compact Monochrome Logo + Chevron Dropdown Trigger */}
      <button
        type="button"
        onMouseDown={(e) => {
          if (!isNewTab) e.preventDefault();
        }}
        onClick={() => onOpenChange(!open)}
        title={`Search with ${current.label} — click to switch`}
        aria-label={`Search engine: ${current.label}. Click to change search engine`}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={
          isNewTab
            ? 'flex items-center gap-1 h-8 pl-2 pr-1.5 rounded-full transition-all duration-150 hover:bg-[var(--bg-surface-hover)] cursor-pointer select-none'
            : 'flex items-center gap-0.5 h-6 pl-1.5 pr-1 rounded transition-all duration-150 hover:bg-[var(--bg-surface-hover)] cursor-pointer select-none'
        }
        style={{
          backgroundColor: open ? 'var(--accent-soft)' : 'transparent',
          color: open ? 'var(--accent-text)' : 'var(--text-muted)',
        }}
      >
        <SearchEngineLogo
          engine={value}
          size={isNewTab ? 18 : 15}
          monochrome
          className={open ? 'opacity-100' : 'opacity-85'}
        />
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          style={{ opacity: 0.8 }}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Choose default search engine"
          className={
            isNewTab
              ? 'absolute right-0 top-[calc(100%+12px)] w-52 max-h-72 overflow-y-auto rounded-xl p-1.5 shadow-xl border z-50 text-left'
              : 'absolute right-0 top-[calc(100%+8px)] w-52 max-h-72 overflow-y-auto rounded-lg p-1.5 shadow-xl border z-50 text-left'
          }
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {GROUPS.map((group, groupIdx) => {
            const items = SEARCH_ENGINES.filter((item) => item.group === group.key);
            return (
              <div key={group.key}>
                {groupIdx > 0 && (
                  <div
                    className="my-1 border-t"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                )}
                <div
                  className="px-2.5 py-1 text-[10.5px] font-medium"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {group.label}
                </div>
                {items.map((engine) => {
                  const selected = engine.id === value;
                  return (
                    <button
                      key={engine.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(engine.id);
                        onOpenChange(false);
                      }}
                      className="flex items-center justify-between gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer text-left"
                      style={{
                        backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                        color: selected ? 'var(--accent-text)' : 'var(--text-primary)',
                      }}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <SearchEngineLogo
                          engine={engine.id}
                          size={15}
                          monochrome
                          className={selected ? 'opacity-100' : 'opacity-80'}
                        />
                        <span className="truncate">{engine.label}</span>
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
