import { Lock, Shield, ShieldAlert, ShieldOff, X } from 'lucide-react';
import type { BrowserTab } from '../types/browser';
import { formatBytes, getHostnameLabel, isInternalUrl } from '../utils/browserHelpers';

interface ShieldPopoverProps {
  tab: BrowserTab;
  globalShieldEnabled: boolean;
  isSiteDisabled: boolean;
  onToggleSiteOverride: (hostname: string) => void;
  onClose: () => void;
}

export function ShieldPopover({
  tab,
  globalShieldEnabled,
  isSiteDisabled,
  onToggleSiteOverride,
  onClose,
}: ShieldPopoverProps) {
  const isWeb = !isInternalUrl(tab.url);
  const hostname = getHostnameLabel(tab.url);
  const report = tab.browseData?.shieldReport ?? null;
  const activeForSite = globalShieldEnabled && !isSiteDisabled;

  return (
    <div
      role="dialog"
      aria-label="Neel Shield details"
      className="absolute left-3 top-[50px] w-[348px] max-w-[calc(100vw-24px)] rounded-lg border shadow-xl z-50 overflow-hidden"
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
        <div className="flex items-center gap-2 min-w-0">
          {activeForSite ? (
            <Shield className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
          ) : (
            <ShieldOff className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          )}
          <div className="min-w-0">
            <div
              className="font-display font-semibold text-[13px] truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              Neel Shield
            </div>
            <div
              className="font-mono-tabular text-[11px] truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              {isWeb ? hostname : tab.url}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Neel Shield popover"
          className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          style={{ color: 'var(--text-muted)' }}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* Per-site override toggle */}
        {isWeb && hostname && (
          <div
            className="flex items-center justify-between gap-3 pb-3.5 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                {activeForSite ? 'Shield active for this site' : 'Shield paused on this site'}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Blocks trackers, ad slots, and tracking URL params
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={activeForSite}
              disabled={!globalShieldEnabled}
              onClick={() => onToggleSiteOverride(hostname)}
              className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: activeForSite ? 'var(--accent)' : 'var(--border-strong)',
              }}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                  activeForSite ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        )}

        {/* HTTPS Security Status */}
        {isWeb && (
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              {(report?.httpsSecure ?? tab.url.startsWith('https://')) ? (
                <>
                  <Lock className="w-3.5 h-3.5" style={{ color: 'var(--success)' }} />
                  <span>Encrypted HTTPS connection</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-3.5 h-3.5" style={{ color: 'var(--amber)' }} />
                  <span>Unencrypted HTTP fallback</span>
                </>
              )}
            </span>
            {report?.upgradedFromHttp && (
              <span className="text-[11px] font-medium" style={{ color: 'var(--success)' }}>
                Upgraded
              </span>
            )}
          </div>
        )}

        {/* Metrics & Blocked List */}
        {report ? (
          <>
            <div
              className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded-md border text-center"
              style={{
                backgroundColor: 'var(--bg-chrome)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div>
                <div
                  className="font-mono-tabular text-sm font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {report.blockedItems.length}
                </div>
                <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Trackers
                </div>
              </div>
              <div>
                <div
                  className="font-mono-tabular text-sm font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {report.strippedParams.length}
                </div>
                <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  URL params
                </div>
              </div>
              <div>
                <div
                  className="font-mono-tabular text-sm font-semibold"
                  style={{ color: 'var(--accent-text)' }}
                >
                  {formatBytes(report.estimatedSavedBytes)}
                </div>
                <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Saved
                </div>
              </div>
            </div>

            {report.blockedItems.length > 0 ? (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {report.blockedItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 py-1.5 border-b last:border-b-0 text-[11.5px]"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div
                        className="font-mono-tabular font-medium truncate"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {item.host}
                      </div>
                      <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {item.category} · {item.reason}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No third-party trackers detected on this page.
              </p>
            )}
          </>
        ) : (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Internal Neel Browser page. Navigate to any website to inspect blocked trackers,
            cosmetic ad-slot rules, and stripped tracking parameters.
          </p>
        )}

        {isWeb && (
          <p
            className="text-[10.5px] leading-relaxed pt-3 border-t"
            style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}
          >
            Best-effort protection: known trackers and tracking parameters are blocked. In native
            mode a few static third-party resources may load before filtering runs.
          </p>
        )}
      </div>
    </div>
  );
}
