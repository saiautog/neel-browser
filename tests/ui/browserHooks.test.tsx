import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ActivePopover } from '../../src/components/CommandBar';
import { STORAGE_KEYS, useBrowserStorage } from '../../src/hooks/useBrowserStorage';
import { useSplitView } from '../../src/hooks/useSplitView';
import { useStatusNotice } from '../../src/hooks/useStatusNotice';
import { useTabZoom } from '../../src/hooks/useTabZoom';
import { useWorkspaces } from '../../src/hooks/useWorkspaces';
import type { BrowserTab, BrowserWorkspace } from '../../src/types/browser';
import {
  createBrowserTab,
  DEFAULT_SETTINGS,
  DEFAULT_WORKSPACE_ID,
  DEFAULT_WORKSPACES,
} from '../../src/utils/browserHelpers';

function useWorkspacesHarness() {
  const [workspaces, setWorkspaces] = useState<BrowserWorkspace[]>(() =>
    DEFAULT_WORKSPACES.map((w) => ({ ...w })),
  );
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [
    createBrowserTab({ workspaceId: DEFAULT_WORKSPACE_ID }),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [, setActivePopover] = useState<ActivePopover>('none');

  const workspacesRef = useRef(workspaces);
  workspacesRef.current = workspaces;
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const activeWorkspaceRef = useRef<BrowserWorkspace>(workspaces[0]);
  const activeTabRef = useRef<BrowserTab>(tabs[0]);

  const { flashNotice } = useStatusNotice();

  const ws = useWorkspaces({
    initialWorkspaceId: DEFAULT_WORKSPACE_ID,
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
  });

  const activeWorkspace = workspaces.find((w) => w.id === ws.activeWorkspaceId) || workspaces[0];
  activeWorkspaceRef.current = activeWorkspace;
  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];
  activeTabRef.current = activeTab;

  return { workspaces, tabs, activeTabId, activeWorkspace, activeTab, ws };
}

function useSplitHarness() {
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [
    createBrowserTab({ workspaceId: DEFAULT_WORKSPACE_ID }),
    createBrowserTab({ workspaceId: DEFAULT_WORKSPACE_ID }),
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [, setActivePopover] = useState<ActivePopover>('none');
  const [splitByWorkspace, setSplitByWorkspace] = useState<Record<string, [string, string] | null>>(
    {},
  );

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabRef = useRef<BrowserTab>(tabs[0]);
  const activeWorkspaceRef = useRef({ id: DEFAULT_WORKSPACE_ID });
  const viewportRef = useRef<HTMLElement | null>(null);

  const split = useSplitView({
    workspaceTabs: tabs,
    activeWorkspaceId: DEFAULT_WORKSPACE_ID,
    splitByWorkspace,
    setSplitByWorkspace,
    activeTabRef,
    activeWorkspaceRef,
    tabsRef,
    setTabs,
    setActiveTabId,
    setActivePopover,
    viewportRef,
  });
  activeTabRef.current = tabs.find((t) => t.id === activeTabId) || tabs[0];

  return { tabs, activeTabId, split };
}

describe('useStatusNotice', () => {
  it('shows a notice and auto-clears it', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStatusNotice());

    act(() => result.current.flashNotice('Hello'));
    expect(result.current.statusNotice).toBe('Hello');

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current.statusNotice).toBeNull();
    vi.useRealTimers();
  });
});

describe('useTabZoom', () => {
  it('warns and skips zoom when the platform does not support it', () => {
    const flash = vi.fn();
    const { result } = renderHook(() => {
      const activeTabRef = useRef<BrowserTab>(createBrowserTab({ url: 'https://example.com' }));
      return useTabZoom({
        nativeMode: true,
        zoomSupported: false,
        activeTabRef,
        flashNotice: flash,
      });
    });

    act(() => result.current.adjustNativeZoom(0.1));
    expect(flash).toHaveBeenCalledWith('Zoom is not supported on this platform.');
  });
});

describe('useWorkspaces', () => {
  it('creates a workspace with a fresh tab and makes it active', () => {
    const { result } = renderHook(() => useWorkspacesHarness());
    const before = result.current.workspaces.length;

    act(() => result.current.ws.handleCreateWorkspace('Test', 'code'));

    expect(result.current.workspaces.length).toBe(before + 1);
    const created = result.current.workspaces[result.current.workspaces.length - 1];
    expect(result.current.ws.activeWorkspaceId).toBe(created.id);
    expect(result.current.tabs.some((t) => t.workspaceId === created.id)).toBe(true);
  });

  it('switches back to a previous workspace', () => {
    const { result } = renderHook(() => useWorkspacesHarness());

    act(() => result.current.ws.handleCreateWorkspace('Temp', 'globe'));
    act(() => result.current.ws.handleSelectWorkspace(DEFAULT_WORKSPACE_ID));

    expect(result.current.ws.activeWorkspaceId).toBe(DEFAULT_WORKSPACE_ID);
  });

  it('deletes a workspace and migrates its tabs', () => {
    const { result } = renderHook(() => useWorkspacesHarness());

    act(() => result.current.ws.handleCreateWorkspace('Temp', 'globe'));
    const tempId = result.current.ws.activeWorkspaceId;
    act(() => result.current.ws.handleDeleteWorkspace(tempId));

    expect(result.current.workspaces.some((w) => w.id === tempId)).toBe(false);
    expect(result.current.tabs.every((t) => t.workspaceId !== tempId)).toBe(true);
  });

  it('moves a tab into another workspace', () => {
    const { result } = renderHook(() => useWorkspacesHarness());
    const tabId = result.current.tabs[0].id;

    act(() => result.current.ws.handleCreateWorkspace('Dest', 'briefcase'));
    const destId = result.current.ws.activeWorkspaceId;
    act(() => result.current.ws.handleMoveTabToWorkspace(tabId, destId));

    expect(result.current.tabs.find((t) => t.id === tabId)?.workspaceId).toBe(destId);
  });
});

describe('useSplitView', () => {
  it('toggles split view on and off', () => {
    const { result } = renderHook(() => useSplitHarness());
    expect(result.current.split.activeSplitPair).toBeNull();

    act(() => result.current.split.handleToggleSplitView());
    expect(result.current.split.activeSplitPair).not.toBeNull();
    expect(result.current.split.splitTabs?.length).toBe(2);

    act(() => result.current.split.handleToggleSplitView());
    expect(result.current.split.activeSplitPair).toBeNull();
  });

  it('swaps the two panes', () => {
    const { result } = renderHook(() => useSplitHarness());
    act(() => result.current.split.handleToggleSplitView());
    const before = result.current.split.activeSplitPair!;

    act(() => result.current.split.handleSwapSplitPanes());
    const after = result.current.split.activeSplitPair!;

    expect(after[0]).toBe(before[1]);
    expect(after[1]).toBe(before[0]);
  });

  it('closes a split pane', () => {
    const { result } = renderHook(() => useSplitHarness());
    act(() => result.current.split.handleToggleSplitView());
    const pair = result.current.split.activeSplitPair!;

    act(() => result.current.split.handleCloseSplitPane(pair[0]));
    expect(result.current.split.activeSplitPair).toBeNull();
  });

  it('opens a specific tab into split view', () => {
    const { result } = renderHook(() => useSplitHarness());
    const otherId = result.current.tabs[1].id;

    act(() => result.current.split.handleOpenTabInSplit(otherId));
    expect(result.current.split.activeSplitPair).not.toBeNull();
    expect(result.current.split.activeSplitPair?.includes(otherId)).toBe(true);
  });
});

describe('useBrowserStorage burn', () => {
  beforeAll(() => {
    // jsdom has no matchMedia; the hook's theme effect needs it on mount.
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
  });

  it('wipes every registered storage key and restores defaults', () => {
    // Seed every key so the hook's initial state reads persisted junk.
    for (const key of Object.values(STORAGE_KEYS)) {
      window.localStorage.setItem(key, '[{"seeded":true}]');
    }
    expect(window.localStorage.length).toBeGreaterThan(0);

    const { result } = renderHook(() => useBrowserStorage());
    expect(result.current.bookmarks).toEqual([{ seeded: true }]);

    act(() => result.current.resetStorageOnBurn());

    for (const key of Object.values(STORAGE_KEYS)) {
      expect(window.localStorage.getItem(key)).toBeNull();
    }
    expect(result.current.bookmarks).toEqual([]);
    expect(result.current.history).toEqual([]);
    expect(result.current.passwords).toEqual([]);
    expect(result.current.downloads).toEqual([]);
    expect(result.current.workspaces.map((w) => w.id)).toEqual(
      expect.arrayContaining([DEFAULT_WORKSPACE_ID]),
    );
    expect(result.current.settings.theme).toBe(DEFAULT_SETTINGS.theme);
  });
});
