import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ModernSelectOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
  group?: string;
  icon?: ReactNode;
}

interface ModernSelectProps<T extends string | number> {
  value: T;
  options: ModernSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  alignMenu?: 'down' | 'up';
  minWidthClass?: string;
}

export function ModernSelect<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  alignMenu = 'down',
  minWidthClass = 'min-w-[210px]',
}: ModernSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedOption = options.find((opt) => opt.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Preserve original group ordering while supporting flat option lists
  const groupedSections: { group: string | null; items: ModernSelectOption<T>[] }[] = [];
  for (const option of options) {
    const key = option.group ?? null;
    const existing = groupedSections.find((sec) => sec.group === key);
    if (existing) {
      existing.items.push(option);
    } else {
      groupedSections.push({ group: key, items: [option] });
    }
  }

  return (
    <div ref={rootRef} className={`relative shrink-0 ${minWidthClass}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        className="w-full h-10 px-3.5 rounded-lg border flex items-center justify-between gap-3 text-[13px] font-medium transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        style={{
          backgroundColor: open ? 'var(--bg-surface)' : 'var(--bg-chrome)',
          borderColor: open ? 'var(--accent)' : 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selectedOption?.icon}
          <span className="truncate tabular-nums">{selectedOption?.label}</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          style={{ color: open ? 'var(--accent-text)' : 'var(--text-muted)' }}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute right-0 ${
            alignMenu === 'up' ? 'bottom-[calc(100%+6px)]' : 'top-[calc(100%+6px)]'
          } w-full min-w-[236px] max-h-72 overflow-y-auto rounded-xl border p-1.5 shadow-xl z-40`}
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {groupedSections.map((section, idx) => (
            <div key={section.group ?? `flat-${idx}`}>
              {idx > 0 && (
                <div
                  className="my-1.5 border-t"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
              )}
              {section.group && (
                <div
                  className="px-2.5 pt-1 pb-1 text-[11px] font-medium"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {section.group}
                </div>
              )}
              <div className="space-y-0.5">
                {section.items.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left transition-colors duration-150 hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                      style={{
                        backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                        color: isSelected ? 'var(--accent-text)' : 'var(--text-primary)',
                      }}
                    >
                      <span className="flex items-center gap-2.5 min-w-0 flex-1">
                        {opt.icon}
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium truncate tabular-nums">
                            {opt.label}
                          </span>
                          {opt.hint && (
                            <span
                              className="block text-[11px] truncate mt-0.5"
                              style={{
                                color: isSelected ? 'var(--accent-text)' : 'var(--text-muted)',
                                opacity: isSelected ? 0.85 : 1,
                              }}
                            >
                              {opt.hint}
                            </span>
                          )}
                        </span>
                      </span>
                      {isSelected && <Check className="w-4 h-4 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
