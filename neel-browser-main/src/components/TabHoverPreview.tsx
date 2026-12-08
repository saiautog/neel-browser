import type { BrowserTab } from '../types/browser';
import { getHostnameLabel } from '../utils/browserHelpers';

interface TabHoverPreviewProps {
  tab: BrowserTab;
  x: number;
  y: number;
  visible: boolean;
}

export function TabHoverPreview({ tab, x, y, visible }: TabHoverPreviewProps) {
  if (!visible) return null;

  const isWeb = !tab.url.startsWith('neel://');
  const hostname = getHostnameLabel(tab.url);

  return (
    <div
      className="fixed z-[60] flex flex-col w-80 rounded-lg border shadow-xl p-3"
      style={{
        left: Math.max(8, Math.min(x, window.innerWidth - 296)),
        top: Math.max(8, Math.min(y - 80, window.innerHeight - 200)),
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
        color: 'var(--text-primary)',
      }}
    >
      <div
        className="flex items-center gap-2 mb-2 border-b shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          Tab preview
        </span>
      </div>
      <div className="flex-1 min-w-0">
        <span
          className="text-sm font-medium truncate block"
          style={{ color: 'var(--text-primary)' }}
          title={tab.title || 'New Tab'}
        >
          {tab.title || 'New Tab'}
        </span>
        {isWeb && (
          <span
            className="text-[10px] truncate block font-mono-tabular mt-1"
            style={{ color: 'var(--text-muted)' }}
            title={hostname}
          >
            {hostname}
          </span>
        )}
        {!isWeb && (
          <span
            className="text-[10px] uppercase tracking-wide block mt-1"
            style={{ color: 'var(--text-muted)' }}
          >
            internal page
          </span>
        )}
      </div>
      <div
        className="flex items-center gap-2 mt-2 pt-2 border-t shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
          {tab.isSleeping ? 'Sleeping' : tab.isPrivate ? 'Private' : 'Active'}
        </span>
        <span
          className="ml-auto text-[10px] font-mono-tabular"
          style={{ color: 'var(--text-muted)' }}
        >
          {tab.isMuted ? 'Muted' : 'Sound on'}
        </span>
      </div>
    </div>
  );
}
