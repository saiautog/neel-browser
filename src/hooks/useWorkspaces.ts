import { useCallback, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { ActivePopover } from '../components/CommandBar';
import type { BrowserTab, BrowserWorkspace, WorkspaceIconId } from '../types/browser';
import { createBrowserTab, INTERNAL_ROUTES } from '../utils/browserHelpers';

type SplitPair = [string, string];
type SplitByWorkspace = Record<string, SplitPair | null>;

interface UseWorkspacesParams {
  initialWorkspaceId: string;
  workspacesRef: MutableRefObject<BrowserWorkspace[]>;
  setWorkspaces: Dispatch<SetStateAction<BrowserWorkspace[]>>;
  tabsRef: MutableRefObject<BrowserTab[]>;
  setTabs: Dispatch<SetStateAction<BrowserTab[]>>;
  activeTabRef: MutableRefObject<BrowserTab>;
  activeTabIdRef: MutableRefObject<string>;
  activeWorkspaceRef: MutableRefObject<BrowserWorkspace>;
  setActiveTabId: Dispatch<SetStateAction<string>>;
  setActivePopover: Dispatch<SetStateAction<ActivePopover>>;
  flashNotice: (message: string) => void;
}

export interface WorkspacesState {
  activeWorkspaceId: string;
  setActiveWorkspaceId: Dispatch<SetStateAction<string>>;
  splitByWorkspace: SplitByWorkspace;
  setSplitByWorkspace: Dispatch<SetStateAction<SplitByWorkspace>>;
  workspaceLastTabRef: MutableRefObject<Record<string, string>>;
  handleSelectWorkspace: (nextWorkspaceId: string) => void;
  handleCreateWorkspace: (name: string, icon: WorkspaceIconId) => void;
  handleDeleteWorkspace: (workspaceId: string) => void;
  handleMoveTabToWorkspace: (tabId: string, targetWorkspaceId: string) => void;
}

export function useWorkspaces({
  initialWorkspaceId,
  workspacesRef,
  setWorkspaces,
  tabsRef,
  setTabs,
  activeTabRef,
  activeTabIdRef,
  activeWorkspaceRef,
  setActiveTabId,
  setActivePopover,
  flashNotice,
}: UseWorkspacesParams): WorkspacesState {
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(initialWorkspaceId);
  const [splitByWorkspace, setSplitByWorkspace] = useState<SplitByWorkspace>({});
  const workspaceLastTabRef = useRef<Record<string, string>>({});

  const handleSelectWorkspace = useCallback(
    (nextWorkspaceId: string) => {
      const currentWsId = activeWorkspaceRef.current.id;
      if (nextWorkspaceId === currentWsId) return;
      workspaceLastTabRef.current[currentWsId] = activeTabRef.current.id;
      setActiveWorkspaceId(nextWorkspaceId);
      setActivePopover('none');

      const existing = tabsRef.current.filter((t) => t.workspaceId === nextWorkspaceId);
      if (existing.length === 0) {
        const fresh = createBrowserTab({ workspaceId: nextWorkspaceId });
        setTabs((prev) => [...prev, fresh]);
        setActiveTabId(fresh.id);
        return;
      }
      const remembered = workspaceLastTabRef.current[nextWorkspaceId];
      const nextActive = existing.find((t) => t.id === remembered) || existing[0];
      setActiveTabId(nextActive.id);
    },
    [activeTabRef, activeWorkspaceRef, setActivePopover, setActiveTabId, setTabs, tabsRef],
  );

  const handleCreateWorkspace = useCallback(
    (name: string, icon: WorkspaceIconId) => {
      const id = `ws-${Date.now()}`;
      const newWs: BrowserWorkspace = { id, name, icon };
      const freshTab = createBrowserTab({ workspaceId: id });
      workspaceLastTabRef.current[activeWorkspaceRef.current.id] = activeTabRef.current.id;
      setWorkspaces((prev) => [...prev, newWs]);
      setTabs((prev) => [...prev, freshTab]);
      setActiveWorkspaceId(id);
      setActiveTabId(freshTab.id);
      flashNotice(`Workspace "${name}" created`);
    },
    [activeTabRef, activeWorkspaceRef, flashNotice, setActiveTabId, setTabs, setWorkspaces],
  );

  const handleDeleteWorkspace = useCallback(
    (workspaceId: string) => {
      const currentWorkspaces = workspacesRef.current;
      if (currentWorkspaces.length <= 1) return;
      const remainingWorkspaces = currentWorkspaces.filter((w) => w.id !== workspaceId);
      const fallbackWs = remainingWorkspaces[0];
      const currentWsId = activeWorkspaceRef.current.id;

      setWorkspaces(remainingWorkspaces);
      setSplitByWorkspace((prev) => {
        const next = { ...prev };
        delete next[workspaceId];
        return next;
      });

      setTabs((prev) => {
        const migrated = prev
          .filter((t) => !(t.workspaceId === workspaceId && t.url === INTERNAL_ROUTES.NEWTAB))
          .map((t) => (t.workspaceId === workspaceId ? { ...t, workspaceId: fallbackWs.id } : t));

        const fallbackTabs = migrated.filter((t) => t.workspaceId === fallbackWs.id);
        if (fallbackTabs.length === 0) {
          const fresh = createBrowserTab({ workspaceId: fallbackWs.id });
          if (currentWsId === workspaceId) {
            setActiveWorkspaceId(fallbackWs.id);
            setActiveTabId(fresh.id);
          }
          return [...migrated, fresh];
        }

        if (currentWsId === workspaceId) {
          setActiveWorkspaceId(fallbackWs.id);
          setActiveTabId(fallbackTabs[0].id);
        }
        return migrated;
      });
    },
    [
      activeWorkspaceRef,
      setActiveTabId,
      setSplitByWorkspace,
      setTabs,
      setWorkspaces,
      workspacesRef,
    ],
  );

  const handleMoveTabToWorkspace = useCallback(
    (tabId: string, targetWorkspaceId: string) => {
      const targetWs = workspacesRef.current.find((w) => w.id === targetWorkspaceId);
      const movingTab = tabsRef.current.find((t) => t.id === tabId);
      if (!targetWs || !movingTab || movingTab.workspaceId === targetWorkspaceId) return;

      const sourceWsId = movingTab.workspaceId;
      const currentWsId = activeWorkspaceRef.current.id;
      setSplitByWorkspace((prev) => {
        const pair = prev[sourceWsId];
        if (!pair || !pair.includes(tabId)) return prev;
        return { ...prev, [sourceWsId]: null };
      });

      setTabs((prev) => {
        const updated = prev.map((t) =>
          t.id === tabId ? { ...t, workspaceId: targetWorkspaceId } : t,
        );
        const remainingSource = updated.filter((t) => t.workspaceId === sourceWsId);
        if (remainingSource.length === 0) {
          const fresh = createBrowserTab({ workspaceId: sourceWsId });
          if (sourceWsId === currentWsId) {
            setActiveTabId(fresh.id);
          }
          return [...updated, fresh];
        }
        if (tabId === activeTabIdRef.current && sourceWsId === currentWsId) {
          setActiveTabId(remainingSource[0].id);
        }
        return updated;
      });

      workspaceLastTabRef.current[targetWorkspaceId] = tabId;
      flashNotice(`Moved tab to ${targetWs.name}`);
    },
    [
      activeTabIdRef,
      activeWorkspaceRef,
      flashNotice,
      setActiveTabId,
      setSplitByWorkspace,
      setTabs,
      tabsRef,
      workspacesRef,
    ],
  );

  return {
    activeWorkspaceId,
    setActiveWorkspaceId,
    splitByWorkspace,
    setSplitByWorkspace,
    workspaceLastTabRef,
    handleSelectWorkspace,
    handleCreateWorkspace,
    handleDeleteWorkspace,
    handleMoveTabToWorkspace,
  };
}
