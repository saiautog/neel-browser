import { useCallback, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { BrowserTab } from '../types/browser';
import { isInternalUrl } from '../utils/browserHelpers';
import { setNativeTabZoom } from '../utils/tauriBridge';

interface UseTabZoomParams {
  nativeMode: boolean;
  zoomSupported: boolean;
  activeTabRef: MutableRefObject<BrowserTab>;
  flashNotice: (message: string) => void;
}

export interface TabZoom {
  adjustNativeZoom: (delta: number | 'reset') => void;
  clearTabZoom: (tabId: string) => void;
  clearAllZoom: () => void;
}

export function useTabZoom({
  nativeMode,
  zoomSupported,
  activeTabRef,
  flashNotice,
}: UseTabZoomParams): TabZoom {
  const tabZoomRef = useRef<Record<string, number>>({});

  const adjustNativeZoom = useCallback(
    (delta: number | 'reset') => {
      const currentTab = activeTabRef.current;
      if (!nativeMode || isInternalUrl(currentTab.url)) return;
      if (!zoomSupported) {
        flashNotice('Zoom is not supported on this platform.');
        return;
      }
      const current = tabZoomRef.current[currentTab.id] ?? 1.0;
      const next =
        delta === 'reset'
          ? 1.0
          : Math.min(2.5, Math.max(0.5, Math.round((current + delta) * 10) / 10));
      tabZoomRef.current[currentTab.id] = next;
      void setNativeTabZoom(currentTab.id, next);
      flashNotice(delta === 'reset' ? 'Zoom reset to 100%' : `Zoom ${Math.round(next * 100)}%`);
    },
    [activeTabRef, flashNotice, nativeMode, zoomSupported],
  );

  const clearTabZoom = useCallback((tabId: string) => {
    delete tabZoomRef.current[tabId];
  }, []);

  const clearAllZoom = useCallback(() => {
    tabZoomRef.current = {};
  }, []);

  return { adjustNativeZoom, clearTabZoom, clearAllZoom };
}
