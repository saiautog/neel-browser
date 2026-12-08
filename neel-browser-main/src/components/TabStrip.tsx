import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  EyeOff,
  Flag,
  FolderInput,
  Link,
  Moon,
  Pin,
  Play,
  Plus,
  Tag,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BrowserTab,
  BrowserWorkspace,
  TabPosition,
  TabGroup,
  TabPriority,
  BrowserContainer,
} from '../types/browser';
import { isInternalUrl } from '../utils/browserHelpers';
import { toggleNativeWindowMaximize } from '../utils/tauriBridge';
import { WorkspaceIcon } from './WorkspacePopover';
import { WindowControls } from './WindowControls';
import { TabHoverPreview } from './TabHoverPreview';

interface TabStripProps {
  position: TabPosition;
  tabs: BrowserTab[];
  activeTabId: string;
  splitTabIds: [string, string] | null;
  workspaces: BrowserWorkspace[];
  activeWorkspace: BrowserWorkspace;
  workspacePopoverOpen: boolean;
  onToggleWorkspacePopover: () => void;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onToggleMuteTab: (tabId: string) => void;
  onTogglePinTab: (tabId: string) => void;
  onSleepTab: (tabId: string) => void;
  onWakeTab: (tabId: string) => void;
  onOpenTabInSplit: (tabId: string) => void;
  onMoveTabToWorkspace: (tabId: string, workspaceId: string) => void;
  onNewTab: () => void;
  onDuplicateTab: (tabId: string) => void;
  onSleepOtherTabs: () => void;
  flashNotice: (message: string) => void;
  nativeMode: boolean;
  minTabWidthPx: number;
  tabGroups: TabGroup[];
  onAddTabToGroup: (tabId: string, groupId: string) => void;
  onRemoveTabFromGroup: (tabId: string) => void;
  containers: BrowserContainer[];
  onSetTabContainer: (tabId: string, containerId: string | undefined) => void;
  onSetTabPriority: (tabId: string, priority: TabPriority) => void;
}

interface TabContextMenuState {
  tabId: string;
  x: number;
  y: number;
}

export function TabStrip({
  position,
  tabs,
  activeTabId,
  splitTabIds,
  workspaces,
  activeWorkspace,
  workspacePopoverOpen,
  onToggleWorkspacePopover,
  onSelectTab,
  onCloseTab,
  onToggleMuteTab,
  onTogglePinTab,
  onSleepTab,
  onWakeTab,
  onOpenTabInSplit,
  onMoveTabToWorkspace,
  onNewTab,
  onDuplicateTab,
  onSleepOtherTabs,
  flashNotice,
  nativeMode,
  minTabWidthPx,
  tabGroups,
  onAddTabToGroup,
  onRemoveTabFromGroup,
  containers,
  onSetTabContainer,
  onSetTabPriority,
}: TabStripProps) {
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const [hoveredTab, setHoveredTab] = useState<{ tabId: string; x: number; y: number } | null>(
    null,
  );
  const menuRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const holdRef = useRef<{ delay: number | null; interval: number | null }>({
    delay: null,
    interval: null,
  });
  const suppressArrowClickRef = useRef(false);

  const stopHold = useCallback(() => {
    if (holdRef.current.delay !== null) {
      window.clearTimeout(holdRef.current.delay);
      holdRef.current.delay = null;
    }
    if (holdRef.current.interval !== null) {
      window.clearInterval(holdRef.current.interval);
      holdRef.current.interval = null;
    }
  }, []);

  const finishHold = useCallback(() => {
    stopHold();
    window.setTimeout(() => {
      suppressArrowClickRef.current = false;
    }, 0);
  }, [stopHold]);

  useEffect(() => {
    const release = () => finishHold();
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
      stopHold();
    };
  }, [finishHold, stopHold]);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const contextTab = contextMenu ? (tabs.find((t) => t.id === contextMenu.tabId) ?? null) : null;
  const otherWorkspaces = workspaces.filter((w) => w.id !== activeWorkspace.id);
  const isVertical = position === 'left' || position === 'right';
  const isBottom = position === 'bottom';
  const tabTitleKey = tabs.map((tab) => `${tab.id}:${tab.title}`).join('|');

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || isVertical) {
      setScrollState((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }

    const update = () => {
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft < maxScroll - 1;
      setScrollState((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right },
      );
    };

    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (observer) {
      observer.observe(el);
      Array.from(el.children).forEach((child) => observer.observe(child));
    }

    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      observer?.disconnect();
    };
  }, [activeTabId, isVertical, position, tabTitleKey, tabs.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (isVertical || !el) return;
    const activeTab = Array.from(el.children).find(
      (child) => (child as HTMLElement).dataset.tabId === activeTabId,
    ) as HTMLElement | undefined;
    if (!activeTab) return;

    const strip = el.getBoundingClientRect();
    const tab = activeTab.getBoundingClientRect();
    if (tab.left < strip.left - 1) {
      el.scrollBy({ left: tab.left - strip.left - 4, behavior: 'smooth' });
    } else if (tab.right > strip.right + 1) {
      el.scrollBy({ left: tab.right - strip.right + 4, behavior: 'smooth' });
    }
  }, [activeTabId, isVertical]);

  const scrollTabs = (direction: 'left' | 'right', behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    if (!el) return;
    const strip = el.getBoundingClientRect();
    const children = Array.from(el.children) as HTMLElement[];

    if (direction === 'right') {
      const target = children.find(
        (child) => child.getBoundingClientRect().right > strip.right + 1,
      );
      if (target) {
        el.scrollBy({
          left: target.getBoundingClientRect().right - strip.right,
          behavior,
        });
      }
      return;
    }

    const target = children
      .slice()
      .reverse()
      .find((child) => child.getBoundingClientRect().left < strip.left - 1);
    if (target) {
      el.scrollBy({ left: target.getBoundingClientRect().left - strip.left, behavior });
    }
  };

  const startTabScrollHold = (
    direction: 'left' | 'right',
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    stopHold();
    suppressArrowClickRef.current = true;
    scrollTabs(direction, 'smooth');

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Global pointerup still stops scrolling if capture is unavailable.
    }

    holdRef.current.delay = window.setTimeout(() => {
      holdRef.current.delay = null;
      holdRef.current.interval = window.setInterval(() => {
        scrollTabs(direction, 'auto');
      }, 110);
    }, 320);
  };

  const handleArrowClick = (direction: 'left' | 'right') => {
    if (suppressArrowClickRef.current) {
      suppressArrowClickRef.current = false;
      return;
    }
    scrollTabs(direction, 'smooth');
  };

  const renderScrollArrow = (direction: 'left' | 'right') => {
    const Icon = direction === 'left' ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        onPointerDown={(event) => startTabScrollHold(direction, event)}
        onPointerUp={(event) => {
          event.stopPropagation();
          finishHold();
        }}
        onPointerCancel={finishHold}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={() => handleArrowClick(direction)}
        title={`Scroll tabs ${direction}`}
        aria-label={`Scroll tabs ${direction}`}
        className="flex items-center justify-center w-6 h-7 rounded-md shrink-0 cursor-pointer transition-colors"
        style={{ color: 'var(--text-secondary)' }}
      >
        <Icon className="w-3.5 h-3.5" />
      </button>
    );
  };

  const workspaceTrigger = (
    <button
      type="button"
      onClick={onToggleWorkspacePopover}
      aria-expanded={workspacePopoverOpen}
      aria-haspopup="dialog"
      title={`Workspace: ${activeWorkspace.name} — click to switch`}
      aria-label={`Workspace: ${activeWorkspace.name}. Click to switch workspace`}
      className="flex items-center justify-center gap-1 h-7 px-2 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] shrink-0 cursor-pointer"
      style={{
        backgroundColor: workspacePopoverOpen ? 'var(--accent-soft)' : 'transparent',
        color: workspacePopoverOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
      }}
    >
      <WorkspaceIcon icon={activeWorkspace.icon} className="w-3.5 h-3.5" />
      <ChevronDown
        className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
          workspacePopoverOpen ? 'rotate-180' : ''
        }`}
        style={{ opacity: 0.75 }}
      />
    </button>
  );

  const newTabButton = (
    <button
      type="button"
      onClick={onNewTab}
      title="New Tab (Alt+T)"
      aria-label="New Tab"
      className="flex items-center justify-center w-7 h-7 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] shrink-0 cursor-pointer"
      style={{ color: 'var(--text-secondary)' }}
    >
      <Plus className="w-3.5 h-3.5" />
    </button>
  );

  const openTabContextMenu = (e: React.MouseEvent, tabId: string) => {
    e.preventDefault();
    const menuWidth = 208;
    const menuHeight = 270;
    const x = Math.min(e.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({ tabId, x: Math.max(8, x), y: Math.max(8, y) });
  };

  const renderTabItem = (tab: BrowserTab) => {
    const isActive = tab.id === activeTabId;
    const isInSplit = Boolean(splitTabIds && splitTabIds.includes(tab.id));
    const isYouTubeWatch =
      tab.browseData?.kind === 'youtube' && tab.browseData.youtubeData?.kind === 'watch';
    const showAlwaysAudioIcon = tab.isMuted || isYouTubeWatch;
    const canMute = !isInternalUrl(tab.url) || tab.isMuted;

    const tabContainerClass = isVertical
      ? 'group flex items-center gap-2 h-8 w-full px-2.5 rounded-md cursor-pointer transition-colors relative shrink-0'
      : `group flex items-center gap-1.5 h-[31px] px-2.5 cursor-pointer transition-colors relative shrink-0 ${
          isBottom ? 'rounded-b-md' : 'rounded-t-md'
        }`;

    const tabContainerStyle: React.CSSProperties = isVertical
      ? {
          backgroundColor: isActive
            ? 'var(--bg-surface)'
            : isInSplit
              ? 'var(--bg-surface-hover)'
              : 'transparent',
          color: isActive
            ? 'var(--text-primary)'
            : tab.isSleeping
              ? 'var(--text-muted)'
              : 'var(--text-secondary)',
          border:
            isActive || isInSplit ? '1px solid var(--border-subtle)' : '1px solid transparent',
        }
      : {
          backgroundColor: isActive
            ? 'var(--bg-surface)'
            : isInSplit
              ? 'var(--bg-surface-hover)'
              : 'transparent',
          color: isActive
            ? 'var(--text-primary)'
            : tab.isSleeping
              ? 'var(--text-muted)'
              : 'var(--text-secondary)',
          borderTop:
            !isBottom && (isActive || isInSplit)
              ? '1px solid var(--border-subtle)'
              : '1px solid transparent',
          borderBottom:
            isBottom && (isActive || isInSplit)
              ? '1px solid var(--border-subtle)'
              : '1px solid transparent',
          borderLeft:
            isActive || isInSplit ? '1px solid var(--border-subtle)' : '1px solid transparent',
          borderRight:
            isActive || isInSplit ? '1px solid var(--border-subtle)' : '1px solid transparent',
          marginBottom: !isBottom && isActive ? '-1px' : '0px',
          marginTop: isBottom && isActive ? '-1px' : '0px',
          // User-configured minimum tab width; the strip scrolls past it instead
          // of shrinking tabs further (pinned tabs stay compact).
          minWidth: tab.isPinned ? 36 : minTabWidthPx,
          maxWidth: tab.isPinned ? 36 : Math.max(minTabWidthPx + 80, 216),
        };

    return (
      <div
        key={tab.id}
        data-tab-id={tab.id}
        role="tab"
        aria-selected={isActive}
        tabIndex={0}
        onClick={() => onSelectTab(tab.id)}
        onMouseEnter={(e) => {
          setHoveredTab({ tabId: tab.id, x: e.clientX, y: e.clientY });
        }}
        onMouseLeave={() => {
          setHoveredTab(null);
        }}
        onMouseMove={(e) => {
          if (hoveredTab?.tabId === tab.id) {
            setHoveredTab({ tabId: tab.id, x: e.clientX, y: e.clientY });
          }
        }}
        onContextMenu={(e) => openTabContextMenu(e, tab.id)}
        onAuxClick={(e) => {
          if (e.button === 1 && !tab.isPinned) {
            e.preventDefault();
            onCloseTab(tab.id);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTab(tab.id);
          }
        }}
        title={`${tab.title || 'New Tab'}${tab.isMuted ? ' (Muted)' : ''} — right-click for options`}
        className={tabContainerClass}
        style={tabContainerStyle}
      >
        {/* Loading / Sleeping / Private / Split / Pinned indicator */}
        {tab.status === 'loading' ? (
          <span
            className="w-3 h-3 rounded-full border-[1.5px] border-t-transparent animate-spin shrink-0"
            style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }}
          />
        ) : tab.isSleeping ? (
          <Moon
            className="w-3 h-3 shrink-0 opacity-75"
            style={{ color: 'var(--text-muted)' }}
            aria-label="Sleeping tab"
          />
        ) : tab.isPrivate ? (
          <EyeOff
            className="w-3 h-3 shrink-0"
            style={{ color: 'var(--accent-text)' }}
            aria-label="Private tab"
          />
        ) : isInSplit ? (
          <Columns2
            className="w-3 h-3 shrink-0"
            style={{ color: isActive ? 'var(--accent-text)' : 'var(--text-muted)' }}
            aria-label="In Split View"
          />
        ) : tab.isPinned ? (
          <Pin
            className="w-3 h-3 shrink-0"
            style={{ color: 'var(--accent-text)' }}
            aria-label="Pinned tab"
          />
        ) : null}

        {/* Tab group color indicator */}
        {tab.groupId && (
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor:
                tabGroups.find((g) => g.id === tab.groupId)?.color ?? 'var(--accent)',
              boxShadow: '0 0 0 1px var(--border-subtle)',
            }}
            aria-label="Tab group"
          />
        )}

        {/* Container color indicator */}
        {tab.containerId && (
          <span
            className="w-2 h-2 rounded-full shrink-0 opacity-75"
            style={{
              backgroundColor:
                containers.find((c) => c.id === tab.containerId)?.color ?? 'var(--text-muted)',
              boxShadow: '0 0 0 1px var(--border-subtle)',
            }}
            aria-label="Container tab"
          />
        )}

        <span
          className={`text-[12.5px] truncate flex-1 ${
            isActive ? 'font-medium' : 'font-normal'
          } ${tab.isSleeping ? 'opacity-65' : ''}`}
        >
          {tab.title || 'New Tab'}
        </span>

        {/* Per-Tab Mute / Unmute Button */}
        {canMute && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMuteTab(tab.id);
            }}
            title={tab.isMuted ? 'Unmute tab' : 'Mute tab'}
            aria-label={tab.isMuted ? `Unmute ${tab.title}` : `Mute ${tab.title}`}
            className={`flex items-center justify-center w-4 h-4 rounded hover:bg-[var(--bg-surface-hover)] transition-opacity shrink-0 cursor-pointer ${
              showAlwaysAudioIcon
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-80 focus:opacity-100'
            }`}
            style={{
              color: tab.isMuted ? 'var(--danger)' : 'var(--text-muted)',
            }}
          >
            {tab.isMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
          </button>
        )}

        {!tab.isPinned && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCloseTab(tab.id);
            }}
            aria-label={`Close ${tab.title || 'tab'}`}
            className="flex items-center justify-center w-4 h-4 rounded hover:bg-[var(--bg-surface-hover)] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0 cursor-pointer"
            style={{
              color: 'var(--text-muted)',
              opacity: isActive ? 0.75 : undefined,
            }}
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>
    );
  };

  const contextMenuNode = contextMenu && contextTab && (
    <div
      ref={menuRef}
      role="menu"
      className="fixed w-52 rounded-lg p-1.5 shadow-xl border z-50"
      style={{
        left: contextMenu.x,
        top: contextMenu.y,
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onToggleMuteTab(contextTab.id);
          setContextMenu(null);
        }}
        className="flex items-center justify-between gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
        style={{ color: 'var(--text-primary)' }}
      >
        <span className="flex items-center gap-2">
          {contextTab.isMuted ? (
            <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          ) : (
            <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          )}
          <span>{contextTab.isMuted ? 'Unmute Tab' : 'Mute Tab'}</span>
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onOpenTabInSplit(contextTab.id);
          setContextMenu(null);
        }}
        className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
        style={{ color: 'var(--text-primary)' }}
      >
        <Columns2 className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
        <span>
          {splitTabIds?.includes(contextTab.id) ? 'Exit Split View' : 'Open in Split View'}
        </span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onTogglePinTab(contextTab.id);
          setContextMenu(null);
        }}
        className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
        style={{ color: 'var(--text-primary)' }}
      >
        <Pin className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
        <span>{contextTab.isPinned ? 'Unpin Tab' : 'Pin Tab'}</span>
      </button>

      {contextTab.isSleeping ? (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onWakeTab(contextTab.id);
            setContextMenu(null);
          }}
          className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <Play className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>Wake Tab</span>
        </button>
      ) : (
        contextTab.id !== activeTabId &&
        !isInternalUrl(contextTab.url) && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onSleepTab(contextTab.id);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Moon className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            <span>Sleep Tab</span>
          </button>
        )
      )}

      {!contextTab.isPinned && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onDuplicateTab(contextTab.id);
            setContextMenu(null);
          }}
          className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <Copy className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>Duplicate Tab</span>
        </button>
      )}

      {/* Tab group management */}
      {tabGroups.length > 0 && (
        <>
          {contextTab.groupId ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onRemoveTabFromGroup(contextTab.id);
                setContextMenu(null);
              }}
              className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <X className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Remove from group</span>
            </button>
          ) : (
            tabGroups.map((group) => (
              <button
                key={group.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  onAddTabToGroup(contextTab.id, group.id);
                  setContextMenu(null);
                }}
                className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: group.color }}
                />
                <span>Add to "{group.name}"</span>
              </button>
            ))
          )}
        </>
      )}

      {/* Container selector */}
      {containers.length > 0 && (
        <>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <Tag className="w-3 h-3" />
            <span>Container</span>
          </div>
          {containers.map((container) => (
            <button
              key={container.id}
              type="button"
              role="menuitem"
              onClick={() => {
                onSetTabContainer(contextTab.id, container.id);
                setContextMenu(null);
              }}
              className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: container.color }}
              />
              <span>{container.name}</span>
            </button>
          ))}
        </>
      )}
      {!contextTab.isPinned && isInternalUrl(contextTab.url) === false && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(contextTab.url);
                flashNotice('Tab URL copied');
              }
              setContextMenu(null);
            }}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Link className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            <span>Copy tab URL</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(contextTab.title || contextTab.url);
                flashNotice('Tab title copied');
              }
              setContextMenu(null);
            }}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            style={{ color: 'var(--text-primary)' }}
          >
            <Link className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
            <span>Copy page title</span>
          </button>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
        </>
      )}

      {/* Tab priority */}
      {contextTab.status !== 'discarded' && (
        <>
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <Flag className="w-3 h-3" />
            <span>Tab priority</span>
          </div>
          {(['normal', 'high', 'pinned-always'] as const).map((priority) => (
            <button
              key={priority}
              type="button"
              role="menuitem"
              onClick={() => {
                onSetTabPriority(contextTab.id, priority);
                setContextMenu(null);
              }}
              className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span
                className="text-[10px] uppercase tracking-wide shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                {priority}
              </span>
              {contextTab.priority === priority && (
                <span
                  className="text-[10px] font-mono-tabular"
                  style={{ color: 'var(--accent-text)' }}
                >
                  active
                </span>
              )}
            </button>
          ))}
        </>
      )}

      {/* Wake discarded tab */}
      {contextTab.status === 'discarded' && (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onWakeTab(contextTab.id);
            setContextMenu(null);
          }}
          className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <Play className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
          <span>Wake Tab</span>
        </button>
      )}

      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onSleepOtherTabs();
          setContextMenu(null);
        }}
        className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
        style={{ color: 'var(--text-primary)' }}
      >
        <Moon className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
        <span>Sleep Other Tabs</span>
      </button>

      {otherWorkspaces.length > 0 && (
        <>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 text-[10.5px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            <FolderInput className="w-3 h-3" />
            <span>Move to workspace</span>
          </div>
          {otherWorkspaces.map((ws) => (
            <button
              key={ws.id}
              type="button"
              role="menuitem"
              onClick={() => {
                onMoveTabToWorkspace(contextTab.id, ws.id);
                setContextMenu(null);
              }}
              className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <WorkspaceIcon icon={ws.icon} className="w-3.5 h-3.5" />
              <span className="truncate">{ws.name}</span>
            </button>
          ))}
        </>
      )}

      {!contextTab.isPinned && (
        <>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCloseTab(contextTab.id);
              setContextMenu(null);
            }}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs font-medium text-left hover:bg-[var(--danger-soft)] cursor-pointer"
            style={{ color: 'var(--danger)' }}
          >
            <X className="w-3.5 h-3.5" />
            <span>Close Tab</span>
          </button>
        </>
      )}
    </div>
  );

  // Vertical Sidebar Layout (Left or Right)
  if (isVertical) {
    return (
      <aside
        role="tablist"
        aria-orientation="vertical"
        aria-label="Browser tabs"
        className={`flex flex-col w-[220px] h-full select-none shrink-0 ${
          position === 'left' ? 'border-r' : 'border-l'
        }`}
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          data-tauri-drag-region=""
          className="flex items-center gap-2 h-10 px-2 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1" onMouseDown={(e) => e.stopPropagation()}>
            {workspaceTrigger}
            {newTabButton}
          </div>
          <div
            data-tauri-drag-region=""
            className="h-7 flex-1 min-w-[12px] cursor-move"
            onDoubleClick={() => void toggleNativeWindowMaximize()}
          />
          {nativeMode && <WindowControls />}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5">
          {tabs.map(renderTabItem)}
        </div>

        {contextMenuNode}
        {hoveredTab && (
          <TabHoverPreview
            tab={tabs.find((t) => t.id === hoveredTab.tabId)!}
            x={hoveredTab.x}
            y={hoveredTab.y}
            visible={true}
          />
        )}
      </aside>
    );
  }

  // Horizontal Strip Layout (Top or Bottom)
  return (
    <div
      role="tablist"
      aria-orientation="horizontal"
      aria-label="Browser tabs"
      data-tauri-drag-region=""
      className={`flex items-center gap-1 h-[38px] px-2 select-none shrink-0 ${
        isBottom ? 'border-t' : 'border-b'
      }`}
      style={{
        backgroundColor: 'var(--bg-chrome)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {workspaceTrigger}

      {scrollState.left && renderScrollArrow('left')}

      <div
        ref={scrollRef}
        className="no-scrollbar flex items-center gap-1 min-w-0 max-w-full h-full overflow-x-auto"
      >
        {tabs.map(renderTabItem)}
      </div>

      {scrollState.right && renderScrollArrow('right')}

      {newTabButton}

      {nativeMode && (
        <>
          <div aria-hidden="true" data-tauri-drag-region="" className="min-w-[8px] flex-1 h-full" />
          <span
            aria-hidden="true"
            className={`h-4 w-px mx-0.5 shrink-0 ${isBottom ? 'mt-[8px]' : 'mb-[8px]'}`}
            style={{ backgroundColor: 'var(--border-subtle)' }}
          />
          <WindowControls />
        </>
      )}

      {contextMenuNode}
      {hoveredTab && (
        <TabHoverPreview
          tab={tabs.find((t) => t.id === hoveredTab.tabId)!}
          x={hoveredTab.x}
          y={hoveredTab.y}
          visible={true}
        />
      )}
    </div>
  );
}
