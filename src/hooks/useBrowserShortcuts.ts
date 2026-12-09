import { useEffect } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import type { ActivePopover } from '../components/CommandBar';
import type { BrowserTab, BrowserWorkspace } from '../types/browser';
import { INTERNAL_ROUTES } from '../utils/browserHelpers';

interface UseBrowserShortcutsParams {
  nativeMode: boolean;
  activeTabRef: MutableRefObject<BrowserTab>;
  workspacesRef: MutableRefObject<BrowserWorkspace[]>;
  activePopover: ActivePopover;
  burnConfirmOpen: boolean;
  addressInputRef: RefObject<HTMLInputElement | null>;
  setActivePopover: Dispatch<SetStateAction<ActivePopover>>;
  setBurnConfirmOpen: Dispatch<SetStateAction<boolean>>;
  onNavigateInternal: (tabId: string, route: string) => void;
  onNewTab: (isPrivate: boolean) => void;
  onCloseTab: (tabId: string) => void;
  onReloadTab: (tabId: string) => void;
  onAdjustNativeZoom: (delta: number | 'reset') => void;
  onRequestBurnSession: () => void;
  onToggleMuteTab: (tabId: string) => void;
  onToggleSplitView: () => void;
  onSelectWorkspace: (workspaceId: string) => void;
  onHistoryStep: (tabId: string, direction: -1 | 1) => void;
}

export function useBrowserShortcuts({
  nativeMode,
  activeTabRef,
  workspacesRef,
  activePopover,
  burnConfirmOpen,
  addressInputRef,
  setActivePopover,
  setBurnConfirmOpen,
  onNavigateInternal,
  onNewTab,
  onCloseTab,
  onReloadTab,
  onAdjustNativeZoom,
  onRequestBurnSession,
  onToggleMuteTab,
  onToggleSplitView,
  onSelectWorkspace,
  onHistoryStep,
}: UseBrowserShortcutsParams) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const currentTab = activeTabRef.current;
      const mod = e.metaKey || e.ctrlKey;

      if (mod && (e.key.toLowerCase() === 'k' || (nativeMode && e.key.toLowerCase() === 'l'))) {
        e.preventDefault();
        setActivePopover('none');
        addressInputRef.current?.focus();
        addressInputRef.current?.select();
        return;
      }

      if (mod && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setActivePopover('none');
        onNavigateInternal(currentTab.id, INTERNAL_ROUTES.DOWNLOADS);
        return;
      }

      if (nativeMode && mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 't') {
          e.preventDefault();
          onNewTab(false);
          return;
        }
        if (lower === 'n' && e.shiftKey) {
          e.preventDefault();
          onNewTab(true);
          return;
        }
        if (lower === 'w') {
          e.preventDefault();
          if (!currentTab.isPinned) onCloseTab(currentTab.id);
          return;
        }
        if (lower === 'r') {
          e.preventDefault();
          onReloadTab(currentTab.id);
          return;
        }
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          onAdjustNativeZoom(0.1);
          return;
        }
        if (e.key === '-') {
          e.preventDefault();
          onAdjustNativeZoom(-0.1);
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          onAdjustNativeZoom('reset');
          return;
        }
      }

      if (nativeMode && e.key === 'F5') {
        e.preventDefault();
        onReloadTab(currentTab.id);
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 't') {
          e.preventDefault();
          onNewTab(false);
          return;
        }
        if (key === 'w') {
          e.preventDefault();
          if (!currentTab.isPinned) {
            onCloseTab(currentTab.id);
          }
          return;
        }
        if (key === 'b') {
          e.preventDefault();
          onRequestBurnSession();
          return;
        }
        if (key === 'm') {
          e.preventDefault();
          onToggleMuteTab(currentTab.id);
          return;
        }
        if (key === 's') {
          e.preventDefault();
          onToggleSplitView();
          return;
        }
        if (/^[1-9]$/.test(key)) {
          const idx = Number(key) - 1;
          const ws = workspacesRef.current[idx];
          if (ws) {
            e.preventDefault();
            onSelectWorkspace(ws.id);
          }
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onHistoryStep(currentTab.id, -1);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          onHistoryStep(currentTab.id, 1);
          return;
        }
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          Boolean((e.target as HTMLElement | null)?.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          setActivePopover('none');
          addressInputRef.current?.focus();
          addressInputRef.current?.select();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (burnConfirmOpen) {
          setBurnConfirmOpen(false);
        } else if (activePopover !== 'none') {
          setActivePopover('none');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activePopover,
    activeTabRef,
    addressInputRef,
    burnConfirmOpen,
    nativeMode,
    onAdjustNativeZoom,
    onCloseTab,
    onHistoryStep,
    onNavigateInternal,
    onNewTab,
    onReloadTab,
    onRequestBurnSession,
    onSelectWorkspace,
    onToggleMuteTab,
    onToggleSplitView,
    setActivePopover,
    setBurnConfirmOpen,
    workspacesRef,
  ]);
}
