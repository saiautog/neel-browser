import { CheckCircle2, Loader2, Pause, ShieldAlert, X, XCircle } from 'lucide-react';
import type { DownloadItem } from '../types/browser';

/** Status badge metadata (label, colors, icon) for a download entry. */
export function downloadStatusMeta(item: DownloadItem) {
  switch (item.status) {
    case 'finished':
      return {
        label: 'Completed',
        color: 'var(--success)',
        background: 'var(--success-soft, rgba(22, 163, 74, 0.12))',
        icon: CheckCircle2,
      };
    case 'failed':
      return {
        label: 'Failed',
        color: 'var(--danger)',
        background: 'var(--danger-soft)',
        icon: XCircle,
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        color: 'var(--text-muted)',
        background: 'var(--bg-surface-hover)',
        icon: X,
      };
    case 'blocked':
      return {
        label: 'Blocked for safety',
        color: 'var(--danger)',
        background: 'var(--danger-soft)',
        icon: ShieldAlert,
      };
    case 'paused':
      return {
        label: 'Paused',
        color: 'var(--amber, #d97706)',
        background: 'var(--accent-soft)',
        icon: Pause,
      };
    default:
      return {
        label: 'Downloading',
        color: 'var(--accent-text)',
        background: 'var(--accent-soft)',
        icon: Loader2,
      };
  }
}
