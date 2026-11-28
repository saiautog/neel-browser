import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  BookOpen,
  Brain,
  Briefcase,
  Camera,
  Check,
  ChevronDown,
  Code2,
  Coffee,
  Dumbbell,
  FileText,
  Film,
  Flame,
  FlaskConical,
  Folder,
  Gamepad2,
  Globe,
  GraduationCap,
  Headphones,
  Home,
  Laptop,
  LayoutGrid,
  Moon,
  Palette,
  Plane,
  Plus,
  Puzzle,
  Rocket,
  ShoppingBag,
  Sparkles,
  Sprout,
  Target,
  Trash2,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';
import type { BrowserWorkspace, TabPosition, WorkspaceIconId } from '../types/browser';

export const WORKSPACE_ICON_OPTIONS: { id: WorkspaceIconId; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'briefcase', label: 'Work' },
  { id: 'book', label: 'Research' },
  { id: 'code', label: 'Dev' },
  { id: 'globe', label: 'Web' },
  { id: 'sparkles', label: 'Focus' },
];

const BUILTIN_PRIMARY_IDS = new Set<string>(WORKSPACE_ICON_OPTIONS.map((o) => o.id));

const MORE_WORKSPACE_ICONS: { id: WorkspaceIconId; label: string }[] = [
  { id: 'rocket', label: 'Launch' },
  { id: 'target', label: 'Goals' },
  { id: 'laptop', label: 'Workspace' },
  { id: 'graduation-cap', label: 'Study' },
  { id: 'palette', label: 'Design' },
  { id: 'headphones', label: 'Audio' },
  { id: 'film', label: 'Media' },
  { id: 'gamepad', label: 'Gaming' },
  { id: 'shopping-bag', label: 'Shopping' },
  { id: 'plane', label: 'Travel' },
  { id: 'dumbbell', label: 'Fitness' },
  { id: 'utensils', label: 'Food' },
  { id: 'brain', label: 'Ideas' },
  { id: 'flask', label: 'Lab' },
  { id: 'sprout', label: 'Growth' },
  { id: 'wallet', label: 'Finance' },
  { id: 'camera', label: 'Photos' },
  { id: 'file-text', label: 'Notes' },
  { id: 'coffee', label: 'Reading' },
  { id: 'zap', label: 'Quick' },
  { id: 'moon', label: 'Night' },
  { id: 'flame', label: 'Hot' },
  { id: 'puzzle', label: 'Projects' },
  { id: 'folder', label: 'Archive' },
];

export function WorkspaceIcon({
  icon,
  className = 'w-3.5 h-3.5',
}: {
  icon: WorkspaceIconId;
  className?: string;
}) {
  const cls = `${className} shrink-0`;
  switch (icon) {
    case 'briefcase':
      return <Briefcase className={cls} />;
    case 'book':
      return <BookOpen className={cls} />;
    case 'code':
      return <Code2 className={cls} />;
    case 'globe':
      return <Globe className={cls} />;
    case 'sparkles':
      return <Sparkles className={cls} />;
    case 'home':
      return <Home className={cls} />;
    case 'rocket':
      return <Rocket className={cls} />;
    case 'target':
      return <Target className={cls} />;
    case 'laptop':
      return <Laptop className={cls} />;
    case 'graduation-cap':
      return <GraduationCap className={cls} />;
    case 'palette':
      return <Palette className={cls} />;
    case 'headphones':
      return <Headphones className={cls} />;
    case 'film':
      return <Film className={cls} />;
    case 'gamepad':
      return <Gamepad2 className={cls} />;
    case 'shopping-bag':
      return <ShoppingBag className={cls} />;
    case 'plane':
      return <Plane className={cls} />;
    case 'dumbbell':
      return <Dumbbell className={cls} />;
    case 'utensils':
      return <Utensils className={cls} />;
    case 'brain':
      return <Brain className={cls} />;
    case 'flask':
      return <FlaskConical className={cls} />;
    case 'sprout':
      return <Sprout className={cls} />;
    case 'wallet':
      return <Wallet className={cls} />;
    case 'camera':
      return <Camera className={cls} />;
    case 'file-text':
      return <FileText className={cls} />;
    case 'coffee':
      return <Coffee className={cls} />;
    case 'zap':
      return <Zap className={cls} />;
    case 'moon':
      return <Moon className={cls} />;
    case 'flame':
      return <Flame className={cls} />;
    case 'puzzle':
      return <Puzzle className={cls} />;
    case 'folder':
      return <Folder className={cls} />;
    default:
      return (
        <span
          aria-hidden="true"
          className="inline-flex items-center justify-center w-3.5 h-3.5 text-[13px] leading-none shrink-0 select-none grayscale"
        >
          {icon}
        </span>
      );
  }
}

interface WorkspacePopoverProps {
  workspaces: BrowserWorkspace[];
  activeWorkspaceId: string;
  tabCounts: Record<string, number>;
  tabPosition?: TabPosition;
  onSelectWorkspace: (workspaceId: string) => void;
  onCreateWorkspace: (name: string, icon: WorkspaceIconId) => void;
  onDeleteWorkspace: (workspaceId: string) => void;
  onClose: () => void;
}

export function WorkspacePopover({
  workspaces,
  activeWorkspaceId,
  tabCounts,
  tabPosition = 'top',
  onSelectWorkspace,
  onCreateWorkspace,
  onDeleteWorkspace,
  onClose,
}: WorkspacePopoverProps) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState<WorkspaceIconId>('code');
  const [moreIconsOpen, setMoreIconsOpen] = useState(false);

  const isMoreIconSelected = !BUILTIN_PRIMARY_IDS.has(newIcon);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreateWorkspace(trimmed, newIcon);
    setNewName('');
    setMoreIconsOpen(false);
    setCreating(false);
    onClose();
  };

  const positionClass =
    tabPosition === 'bottom'
      ? 'left-2 bottom-[42px]'
      : tabPosition === 'right'
        ? 'right-2 top-[44px]'
        : tabPosition === 'left'
          ? 'left-2 top-[44px]'
          : 'left-2 top-[40px]';

  return (
    <div
      role="dialog"
      aria-label="Workspaces"
      className={`absolute ${positionClass} w-72 max-w-[calc(100vw-16px)] rounded-xl border shadow-xl z-50 overflow-hidden`}
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-strong)',
      }}
    >
      <div
        className="flex items-center justify-between px-3.5 py-2.5 border-b"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <span
          className="font-display font-semibold text-xs"
          style={{ color: 'var(--text-primary)' }}
        >
          Workspaces
        </span>
        <span className="font-mono-tabular text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
          Alt+1–{Math.min(9, workspaces.length)}
        </span>
      </div>

      <div className="p-1.5 space-y-0.5 max-h-64 overflow-y-auto">
        {workspaces.map((ws, idx) => {
          const isActive = ws.id === activeWorkspaceId;
          const count = tabCounts[ws.id] ?? 0;
          const canDelete = workspaces.length > 1;

          return (
            <div
              key={ws.id}
              className="group flex items-center gap-1 rounded-lg transition-colors"
              style={{
                backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectWorkspace(ws.id);
                  onClose();
                }}
                className="flex items-center justify-between gap-2.5 flex-1 min-w-0 px-2.5 py-2 rounded-lg text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors"
                style={{
                  color: isActive ? 'var(--accent-text)' : 'var(--text-primary)',
                }}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <WorkspaceIcon icon={ws.icon} className="w-3.5 h-3.5" />
                  <span className="truncate">{ws.name}</span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span
                    className="font-mono-tabular text-[11px]"
                    style={{ color: isActive ? 'var(--accent-text)' : 'var(--text-muted)' }}
                  >
                    {count}
                  </span>
                  {idx < 9 && !isActive && (
                    <span
                      className="font-mono-tabular text-[10px] opacity-60 hidden sm:inline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Alt+{idx + 1}
                    </span>
                  )}
                  {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                </span>
              </button>

              {canDelete && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteWorkspace(ws.id);
                  }}
                  title={`Delete ${ws.name} workspace`}
                  aria-label={`Delete ${ws.name} workspace`}
                  className="flex items-center justify-center w-6 h-6 mr-1 rounded-md opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--danger-soft)] transition-opacity cursor-pointer shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="w-3 h-3 hover:text-[var(--danger)]" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="p-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        {creating ? (
          <form onSubmit={handleCreate} className="space-y-2">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-0.5">
                {WORKSPACE_ICON_OPTIONS.map((opt) => {
                  const selected = newIcon === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setNewIcon(opt.id);
                        setMoreIconsOpen(false);
                      }}
                      title={opt.label}
                      aria-label={opt.label}
                      className="flex items-center justify-center w-7 h-7 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--bg-surface-hover)' : 'transparent',
                        color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      <WorkspaceIcon icon={opt.id} className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>

              {/* Compact Monochrome "More icons" Dropdown Trigger */}
              <button
                type="button"
                onClick={() => setMoreIconsOpen((open) => !open)}
                aria-expanded={moreIconsOpen}
                aria-label="More icons"
                title="More icons"
                className="flex items-center gap-1 h-7 px-1.5 rounded-md border text-xs transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
                style={{
                  backgroundColor:
                    moreIconsOpen || isMoreIconSelected
                      ? 'var(--bg-surface-hover)'
                      : 'var(--bg-chrome)',
                  borderColor:
                    moreIconsOpen || isMoreIconSelected
                      ? 'var(--border-strong)'
                      : 'var(--border-subtle)',
                  color:
                    moreIconsOpen || isMoreIconSelected
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                }}
              >
                {isMoreIconSelected ? (
                  <WorkspaceIcon icon={newIcon} className="w-3.5 h-3.5" />
                ) : (
                  <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                )}
                <ChevronDown
                  className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
                    moreIconsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {/* Expandable Monochrome Icon Grid Dropdown */}
            {moreIconsOpen && (
              <div
                role="listbox"
                aria-label="More icons"
                className="grid grid-cols-6 gap-1 p-1.5 rounded-lg border max-h-36 overflow-y-auto"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {MORE_WORKSPACE_ICONS.map((item) => {
                  const selected = newIcon === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      title={item.label}
                      aria-label={item.label}
                      onClick={() => {
                        setNewIcon(item.id);
                        setMoreIconsOpen(false);
                      }}
                      className="flex items-center justify-center h-7 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--bg-surface-hover)' : 'transparent',
                        color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      <WorkspaceIcon icon={item.id} className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Workspace name..."
                maxLength={24}
                autoFocus
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md border text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                disabled={!newName.trim()}
                className="h-8 px-3 rounded-md text-xs font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                Add
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Workspace</span>
          </button>
        )}
      </div>
    </div>
  );
}
