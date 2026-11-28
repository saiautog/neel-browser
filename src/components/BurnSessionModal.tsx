import { Flame } from 'lucide-react';

interface BurnSessionModalProps {
  onCancel: () => void;
  onConfirm: () => void;
}

export function BurnSessionModal({ onCancel, onConfirm }: BurnSessionModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.45)' }}
      onClick={onCancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="burn-session-modal-title"
        aria-describedby="burn-session-modal-desc"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border p-6 shadow-xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="flex items-start gap-3">
          <div
            className="flex items-center justify-center w-9 h-9 rounded-lg shrink-0 mt-0.5"
            style={{
              backgroundColor: 'var(--danger-soft)',
              color: 'var(--danger)',
            }}
          >
            <Flame className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="burn-session-modal-title"
              className="font-display font-semibold text-base"
              style={{ color: 'var(--text-primary)' }}
            >
              Burn browsing session?
            </h2>
            <p
              id="burn-session-modal-desc"
              className="text-sm leading-relaxed mt-1.5"
              style={{ color: 'var(--text-secondary)' }}
            >
              This action will permanently clear all local browser data — including open tabs,
              history, bookmarks, saved settings, and ephemeral session storage — and reset Neel
              Browser to a fresh New Tab.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 mt-6">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            className="h-9 px-4 rounded-lg border text-xs font-medium transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer whitespace-nowrap"
            style={{
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90 cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'var(--danger)' }}
          >
            <Flame className="w-3.5 h-3.5 shrink-0" />
            <span>Confirm Burn</span>
          </button>
        </div>
      </div>
    </div>
  );
}
