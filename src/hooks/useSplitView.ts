import { useCallback, useMemo, useState } from 'react';
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from 'react';
import type { ActivePopover } from '../components/CommandBar';
import type { BrowserTab } from '../types/browser';
import { createBrowserTab } from '../utils/browserHelpers';

type SplitPair = [string, string];
type SplitByWorkspace = Record<string, SplitPair | null>;

interface UseSplitViewParams {
  workspaceTabs: BrowserTab[];
  activeWorkspaceId: string;
  splitByWorkspace: SplitByWorkspace;
  setSplitByWorkspace: Dispatch<SetStateAction<SplitByWorkspace>>;
  activeTabRef: MutableRefObject<BrowserTab>;
  activeWorkspaceRef: MutableRefObject<{ id: string }>;
  tabsRef: MutableRefObject<BrowserTab[]>;
  setTabs: Dispatch<SetStateAction<BrowserTab[]>>;
  setActiveTabId: Dispatch<SetStateAction<string>>;
  setActivePopover: Dispatch<SetStateAction<ActivePopover>>;
  viewportRef: RefObject<HTMLElement | null>;
}

export interface SplitViewState {
  splitByWorkspace: SplitByWorkspace;
  setSplitByWorkspace: Dispatch<SetStateAction<SplitByWorkspace>>;
  splitRatio: number;
  setSplitRatio: Dispatch<SetStateAction<number>>;
  isDraggingSplit: boolean;
  activeSplitPair: SplitPair | null;
  splitTabs: [BrowserTab, BrowserTab] | null;
  handleToggleSplitView: () => void;
  handleOpenTabInSplit: (tabId: string) => void;
  handleSwapSplitPanes: () => void;
  handleCloseSplitPane: (closingPaneTabId: string) => void;
  handleStartSplitDrag: (e: React.PointerEvent<HTMLDivElement>) => void;
}

export function useSplitView({
  workspaceTabs,
  activeWorkspaceId,
  splitByWorkspace,
  setSplitByWorkspace,
  activeTabRef,
  activeWorkspaceRef,
  tabsRef,
  setTabs,
  setActiveTabId,
  setActivePopover,
  viewportRef,
}: UseSplitViewParams): SplitViewState {
  const [splitRatio, setSplitRatio] = useState<number>(50);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);

  const activeSplitPair = useMemo<SplitPair | null>(() => {
    const pair = splitByWorkspace[activeWorkspaceId];
    if (!pair) return null;
    const [leftId, rightId] = pair;
    if (leftId === rightId) return null;
    const hasLeft = workspaceTabs.some((t) => t.id === leftId);
    const hasRight = workspaceTabs.some((t) => t.id === rightId);
    if (!hasLeft || !hasRight) return null;
    return [leftId, rightId];
  }, [splitByWorkspace, activeWorkspaceId, workspaceTabs]);

  const splitTabs = useMemo<[BrowserTab, BrowserTab] | null>(() => {
    if (!activeSplitPair) return null;
    const left = workspaceTabs.find((t) => t.id === activeSplitPair[0]);
    const right = workspaceTabs.find((t) => t.id === activeSplitPair[1]);
    if (!left || !right) return null;
    return [left, right];
  }, [activeSplitPair, workspaceTabs]);

  const handleToggleSplitView = useCallback(() => {
    setActivePopover('none');
    const wsId = activeWorkspaceRef.current.id;
    const currentTab = activeTabRef.current;
    if (activeSplitPair) {
      setSplitByWorkspace((prev) => ({ ...prev, [wsId]: null }));
      return;
    }

    const otherTab = tabsRef.current.find((t) => t.workspaceId === wsId && t.id !== currentTab.id);
    if (otherTab) {
      setSplitByWorkspace((prev) => ({
        ...prev,
        [wsId]: [currentTab.id, otherTab.id],
      }));
      return;
    }

    const freshRight = createBrowserTab({ workspaceId: wsId });
    setTabs((prev) => [...prev, freshRight]);
    setSplitByWorkspace((prev) => ({
      ...prev,
      [wsId]: [currentTab.id, freshRight.id],
    }));
    setActiveTabId(freshRight.id);
  }, [
    activeSplitPair,
    activeTabRef,
    activeWorkspaceRef,
    setActivePopover,
    setActiveTabId,
    setSplitByWorkspace,
    setTabs,
    tabsRef,
  ]);

  const handleOpenTabInSplit = useCallback(
    (tabId: string) => {
      const wsId = activeWorkspaceRef.current.id;
      const currentTab = activeTabRef.current;
      if (activeSplitPair?.includes(tabId)) {
        setSplitByWorkspace((prev) => ({ ...prev, [wsId]: null }));
        return;
      }
      if (tabId === currentTab.id) {
        handleToggleSplitView();
        return;
      }
      setSplitByWorkspace((prev) => ({
        ...prev,
        [wsId]: [currentTab.id, tabId],
      }));
      setActiveTabId(tabId);
    },
    [
      activeSplitPair,
      activeTabRef,
      activeWorkspaceRef,
      handleToggleSplitView,
      setActiveTabId,
      setSplitByWorkspace,
    ],
  );

  const handleSwapSplitPanes = useCallback(() => {
    const pair = activeSplitPair;
    if (!pair) return;
    setSplitByWorkspace((prev) => ({
      ...prev,
      [activeWorkspaceRef.current.id]: [pair[1], pair[0]],
    }));
  }, [activeSplitPair, activeWorkspaceRef, setSplitByWorkspace]);

  const handleCloseSplitPane = useCallback(
    (closingPaneTabId: string) => {
      const pair = activeSplitPair;
      if (!pair) return;
      const survivingId = pair[0] === closingPaneTabId ? pair[1] : pair[0];
      setSplitByWorkspace((prev) => ({ ...prev, [activeWorkspaceRef.current.id]: null }));
      setActiveTabId(survivingId);
    },
    [activeSplitPair, activeWorkspaceRef, setActiveTabId, setSplitByWorkspace],
  );

  const handleStartSplitDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDraggingSplit(true);
      const onMove = (moveEvent: PointerEvent) => {
        const rect = viewportRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) return;
        const rawPct = ((moveEvent.clientX - rect.left) / rect.width) * 100;
        const clamped = Math.min(75, Math.max(25, rawPct));
        setSplitRatio(Math.round(clamped * 10) / 10);
      };
      const onUp = () => {
        setIsDraggingSplit(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [viewportRef],
  );

  return {
    splitByWorkspace,
    setSplitByWorkspace,
    splitRatio,
    setSplitRatio,
    isDraggingSplit,
    activeSplitPair,
    splitTabs,
    handleToggleSplitView,
    handleOpenTabInSplit,
    handleSwapSplitPanes,
    handleCloseSplitPane,
    handleStartSplitDrag,
  };
}
