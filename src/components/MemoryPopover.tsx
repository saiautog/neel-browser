import { Moon, Pin, Play, X } from 'lucide-react';
import type { BrowserTab } from '../types/browser';
import { estimateTabRamMb, isInternalUrl } from '../utils/browserHelpers';

interface MemoryPopoverProps {
  tabs: BrowserTab[];
  activeTabId: string;
  autoSleepMinutes: number;
  onSleepTab: (tabId: string) => void;
  onWakeTab: (tabId: string) => void;
  onTogglePinTab: (tabId: string) => void;
  onSleepAllInactive: () => void;
  onChangeAutoSleep: (minutes: number) => void;
  onClose: () => void;
}

const SLEEP_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 0.25, label: '15 sec (Demo)' },
  { value: 1, label: '1 min' },
  { value: 5, label: '5 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
];

export function MemoryPopover({
  tabs,
  activeTabId,
  autoSleepMinutes,
  onSleepTab,
  onWakeTab,
  onTogglePinTab,
  onSleepAllInactive,
  onChangeAutoSleep,
  onClose,
}: MemoryPopoverProps) {
  const activeCount = tabs.filter((t) => !t.isSleeping).length;
  const sleepingCount = tabs.filter((t) => t.isSleeping).length;
  const totalRam = tabs.reduce((sum, tab) => sum + estimateTabRamMb(tab), 0);
  const sleepingRam = tabs
    .filter((t) => t.isSleeping)
    .reduce((sum, tab) => sum + estimateTabRamMb(tab), 0);
  const chromiumBaselineMb = 310 + tabs.length * 95;
  const savedVsChromiumMb = Math.max(0, Math.round(chromiumBaselineMb - totalRam));

  const canSleepAnyInactive = tabs.some(
    (t) => t.id !== activeTabId && !t.isSleeping && !t.isPinned && !isInternalUrl(t.url),
  );

  return (
    <div
      role="dialog"
      aria-label="Memory and Tab Sleep"
      className="absolute right-3 top-[50px] w-[372px] max-w-[calc(100vw-24px)] rounded-lg border shadow-xl z-50 overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-3 border-b"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div>
          <h2
            className="font-display font-semibold text-[13px]"
            style={{ color: 'var(--text-primary)' }}
          >
            Memory &amp; Tab Sleep
          </h2>
          <div className="text-[11px] font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
            {activeCount} active · {sleepingCount} sleeping · ~{totalRam.toFixed(1)} MB
            <span style={{ color: 'var(--success)' }}>
              {' '}
              · ~{savedVsChromiumMb} MB saved vs Chromium
            </span>
            {sleepingCount > 0 && (
              <>
                &nbsp;·&nbsp;
                <span style={{ color: 'var(--accent-text)' }}>
                  ~{Math.round(sleepingRam)} MB freed by sleeping tabs
                </span>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Memory and Tab Sleep popover"
          className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Auto-Sleep Timer & Sleep All Action */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="neel-auto-sleep-select"
              className="text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              Auto sleep
            </label>
            <select
              id="neel-auto-sleep-select"
              value={autoSleepMinutes}
              onChange={(e) => onChangeAutoSleep(Number(e.target.value))}
              className="h-7 px-2 rounded-md border text-xs outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {SLEEP_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={onSleepAllInactive}
            disabled={!canSleepAnyInactive}
            className="h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            Sleep All Inactive
          </button>
        </div>

        {/* Open Tabs RAM & Sleep Controls */}
        <div
          className="rounded-md border divide-y max-h-64 overflow-y-auto"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {tabs.map((tab) => {
            const isCurrent = tab.id === activeTabId;
            const isInternal = isInternalUrl(tab.url);
            const ram = estimateTabRamMb(tab);

            return (
              <div
                key={tab.id}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0 flex-1">
                  <div
                    className="font-medium truncate"
                    style={{
                      color: tab.isSleeping ? 'var(--text-muted)' : 'var(--text-primary)',
                    }}
                  >
                    {tab.title || 'New Tab'}
                  </div>
                  <div
                    className="font-mono-tabular text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {ram.toFixed(1)} MB ·{' '}
                    {tab.isSleeping
                      ? 'Sleeping'
                      : isCurrent
                        ? 'Active'
                        : tab.isPinned
                          ? 'Pinned'
                          : 'Awake'}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onTogglePinTab(tab.id)}
                    title={tab.isPinned ? 'Unpin tab' : 'Pin tab (prevent auto-sleep)'}
                    aria-label={tab.isPinned ? 'Unpin tab' : 'Pin tab'}
                    className="flex items-center justify-center w-7 h-7 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                    style={{
                      color: tab.isPinned ? 'var(--accent-text)' : 'var(--text-muted)',
                    }}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>

                  {tab.isSleeping ? (
                    <button
                      type="button"
                      onClick={() => onWakeTab(tab.id)}
                      className="flex items-center gap-1 h-7 px-2 rounded border text-[11px] font-medium hover:bg-[var(--bg-surface-hover)] cursor-pointer whitespace-nowrap"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--accent-text)',
                      }}
                    >
                      <Play className="w-3 h-3" />
                      <span>Wake</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isCurrent || isInternal}
                      onClick={() => onSleepTab(tab.id)}
                      title={
                        isCurrent
                          ? 'Active tab cannot sleep'
                          : isInternal
                            ? 'Internal pages stay lightweight'
                            : 'Put tab to sleep to free RAM'
                      }
                      className="flex items-center gap-1 h-7 px-2 rounded border text-[11px] font-medium hover:bg-[var(--bg-surface-hover)] cursor-pointer whitespace-nowrap disabled:opacity-35 disabled:pointer-events-none"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Moon className="w-3 h-3" />
                      <span>Sleep</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
