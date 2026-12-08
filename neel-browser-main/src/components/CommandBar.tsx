import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  ChevronRight,
  Clock,
  Columns2,
  Calculator,
  Cpu,
  Download,
  EyeOff,
  Key,
  Layers,
  Link2Off,
  Undo2,
  Feather,
  Flame,
  Lock,
  Layout,
  Monitor,
  Moon,
  MoreVertical,
  Maximize2,
  Plus,
  RotateCw,
  Settings,
  Shield,
  ShieldAlert,
  ShieldOff,
  Star,
  StickyNote,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  BookmarkItem,
  BrowserTab,
  DownloadItem,
  HistoryRecord,
  SearchEngineId,
  ThemePreference,
} from '../types/browser';
import {
  INTERNAL_ROUTES,
  isInternalUrl,
  isMathQuery,
  evaluateMath,
  convertUnits,
  resolveAddressInput,
} from '../utils/browserHelpers';
import { SearchEnginePicker } from './SearchEnginePicker';

export type ActivePopover =
  'none' | 'workspace' | 'shield' | 'menu' | 'memory' | 'downloads' | 'search-engine';

/** A local (history/bookmark) address-bar suggestion. */
export interface AddressSuggestion {
  url: string;
  title: string;
  kind: 'bookmark' | 'history';
}

interface CommandBarProps {
  activeTab: BrowserTab;
  isSplitActive: boolean;
  themePreference: ThemePreference;
  searchEngine: SearchEngineId;
  lowBandwidth: boolean;
  isBookmarked: boolean;
  downloads: DownloadItem[];
  history: HistoryRecord[];
  bookmarks: BookmarkItem[];
  activePopover: ActivePopover;
  addressInputRef: React.RefObject<HTMLInputElement | null>;
  onNavigateAddress: (raw: string) => void;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onToggleReader: () => void;
  onToggleBookmark: () => void;
  onToggleSplitView: () => void;
  onToggleMuteTab: () => void;
  onOpenInternalRoute: (route: string) => void;
  onNewTab: (isPrivate?: boolean) => void;
  onReopenClosedTab: () => void;
  onCopyCleanLink: () => void;
  onToggleLowBandwidth: () => void;
  onBurnSession: () => void;
  onSetTheme: (theme: ThemePreference) => void;
  onChangeSearchEngine: (engine: SearchEngineId) => void;
  onSetActivePopover: (popover: ActivePopover) => void;
  onToggleTabSwitcher: () => void;
  onOpenReadingList: () => void;
  onAddToReadingList: () => void;
  onSavePageAsHtml: () => void;
  onOpenCollections: () => void;
  onOpenNotes: () => void;
  onTogglePictureInPicture: () => void;
  onToggleSidebar: () => void;
  onSavePassword: () => void;
  onGeneratePassword: () => void;
  onToggleForceDarkMode: () => void;
}

const SUGGESTION_LIMIT = 6;

/** Local-only address suggestions: bookmarks first, then recent history. */
function buildSuggestions(
  query: string,
  history: HistoryRecord[],
  bookmarks: BookmarkItem[],
): AddressSuggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2 || q.startsWith('neel://')) return [];
  const seen = new Set<string>();
  const out: AddressSuggestion[] = [];
  for (const bookmark of bookmarks) {
    if (out.length >= SUGGESTION_LIMIT) break;
    if (
      !seen.has(bookmark.url) &&
      (bookmark.title.toLowerCase().includes(q) || bookmark.url.toLowerCase().includes(q))
    ) {
      seen.add(bookmark.url);
      out.push({ url: bookmark.url, title: bookmark.title || bookmark.url, kind: 'bookmark' });
    }
  }
  for (const entry of [...history].sort((a, b) => b.visitedAt - a.visitedAt)) {
    if (out.length >= SUGGESTION_LIMIT) break;
    if (seen.has(entry.url)) continue;
    if (entry.title.toLowerCase().includes(q) || entry.url.toLowerCase().includes(q)) {
      seen.add(entry.url);
      out.push({ url: entry.url, title: entry.title || entry.url, kind: 'history' });
    }
  }
  return out;
}

/** Instant answers for math, unit conversions, and definitions. */
export interface InstantSuggestion {
  url: string;
  title: string;
  kind: 'instant';
}

function buildInstantSuggestions(query: string): InstantSuggestion[] {
  const q = query.trim();
  if (!q) return [];

  const lower = q.toLowerCase();

  // Math: "2+2", "sqrt(16)", etc.
  if (isMathQuery(q)) {
    const result = evaluateMath(q);
    if (result !== null) {
      return [
        {
          url: `neel://instant/math?result=${encodeURIComponent(String(result))}`,
          title: `${q} = ${result}`,
          kind: 'instant',
        },
      ];
    }
  }

  // Unit conversion: "10 km to mi", "100 c to f"
  const conversion = convertUnits(q);
  if (conversion) {
    return [
      {
        url: `neel://instant/convert?result=${encodeURIComponent(conversion)}`,
        title: conversion,
        kind: 'instant',
      },
    ];
  }

  // Define: "define <word>" or "what is <word>"
  const defineMatch = lower.match(/^(define|what is|what's)\s+(.+)$/);
  if (defineMatch) {
    const term = defineMatch[2].trim();
    return [
      {
        url: `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(term)}`,
        title: `Define "${term}" on Wikipedia`,
        kind: 'instant',
      },
    ];
  }

  return [];
}

export function CommandBar({
  activeTab,
  isSplitActive,
  themePreference,
  searchEngine,
  lowBandwidth,
  isBookmarked,
  downloads,
  history,
  bookmarks,
  activePopover,
  addressInputRef,
  onNavigateAddress,
  onBack,
  onForward,
  onReload,
  onToggleReader,
  onToggleBookmark,
  onToggleSplitView,
  onToggleMuteTab,
  onOpenInternalRoute,
  onNewTab,
  onReopenClosedTab,
  onCopyCleanLink,
  onToggleLowBandwidth,
  onBurnSession,
  onSetTheme,
  onChangeSearchEngine,
  onSetActivePopover,
  onToggleTabSwitcher,
  onOpenReadingList,
  onAddToReadingList,
  onSavePageAsHtml,
  onTogglePictureInPicture,
  onToggleSidebar,
  onSavePassword,
  onGeneratePassword,
  onToggleForceDarkMode,
  onOpenCollections,
  onOpenNotes,
}: CommandBarProps) {
  const [addressDraft, setAddressDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const suggestionsRef = useRef<AddressSuggestion[]>([]);

  const suggestions = useMemo(
    () => (focused ? buildSuggestions(addressDraft, history, bookmarks) : []),
    [addressDraft, bookmarks, focused, history],
  );
  suggestionsRef.current = suggestions;

  const instantSuggestions = useMemo(
    () => (focused ? buildInstantSuggestions(addressDraft) : []),
    [addressDraft, focused],
  );

  const chooseSuggestion = (suggestion: AddressSuggestion | InstantSuggestion) => {
    setSuggestionIndex(-1);
    addressInputRef.current?.blur();
    onNavigateAddress(suggestion.url);
  };

  useEffect(() => {
    if (focused) return;
    if (activeTab.url === INTERNAL_ROUTES.NEWTAB) {
      setAddressDraft('');
      return;
    }
    setAddressDraft(activeTab.url);
  }, [activeTab.id, activeTab.url, focused]);

  const canBack = activeTab.historyIndex > 0;
  const canForward = activeTab.historyIndex < activeTab.historyStack.length - 1;
  const isWeb = !isInternalUrl(activeTab.url);
  const canReload = isWeb;
  const report = activeTab.browseData?.shieldReport ?? null;
  const blockedCount = report?.blockedItems.length ?? 0;
  const shieldPaused = report?.shieldPausedForSite ?? false;
  const upgradedFromHttp = report?.upgradedFromHttp ?? false;
  const activeDownloads = downloads.filter((item) => item.status === 'started').length;
  const isHttps = report ? report.httpsSecure : activeTab.url.startsWith('https://');
  const readerAvailable = Boolean(activeTab.browseData?.readerArticle?.isReadable);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const selected =
      suggestionIndex >= 0
        ? [...instantSuggestions, ...suggestionsRef.current][suggestionIndex]
        : null;
    const trimmed = addressDraft.trim();
    if (!trimmed) return;
    setSuggestionIndex(-1);
    addressInputRef.current?.blur();
    onNavigateAddress(selected ? selected.url : trimmed);
  };

  const handleAddressKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const totalSuggestions = instantSuggestions.length + suggestionsRef.current.length;
    if (e.key === 'ArrowDown' && totalSuggestions > 0) {
      e.preventDefault();
      setSuggestionIndex((prev) => Math.min(prev + 1, totalSuggestions - 1));
    } else if (e.key === 'ArrowUp' && totalSuggestions > 0) {
      e.preventDefault();
      setSuggestionIndex((prev) => Math.max(prev - 1, -1));
    } else if (e.key === 'Escape') {
      setSuggestionIndex(-1);
    }
  };

  return (
    <header
      className="flex items-center gap-1.5 h-[46px] px-2.5 border-b shrink-0 relative"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      {/* Back / Forward / Reload (strictly no Home button) */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onBack}
          disabled={!canBack}
          title="Back"
          aria-label="Back"
          className="flex items-center justify-center w-8 h-8 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onForward}
          disabled={!canForward}
          title="Forward"
          aria-label="Forward"
          className="flex items-center justify-center w-8 h-8 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onReload}
          disabled={!canReload}
          title="Reload"
          aria-label="Reload"
          className="flex items-center justify-center w-8 h-8 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
          style={{ color: 'var(--text-primary)' }}
        >
          <RotateCw
            className={`w-3.5 h-3.5 ${activeTab.status === 'loading' ? 'animate-spin' : ''}`}
          />
        </button>
      </div>

      {/* Unified Address / Search Bar with Neel Shield + HTTPS Lock Button */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center flex-1 min-w-0 h-8 rounded-lg px-1.5 gap-1.5 transition-colors"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          border: `1px solid ${focused ? 'var(--accent)' : 'var(--border-subtle)'}`,
        }}
      >
        {/* Neel Shield / HTTPS Lock Button with blocked tracker count badge */}
        <button
          type="button"
          onClick={() => onSetActivePopover(activePopover === 'shield' ? 'none' : 'shield')}
          title={
            upgradedFromHttp
              ? 'Neel Shield · Upgraded to HTTPS'
              : 'Neel Shield & Connection Security'
          }
          aria-label="Neel Shield and security status"
          className="flex items-center gap-1.5 h-6 px-2 rounded-md text-xs font-medium transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0 whitespace-nowrap"
          style={{
            backgroundColor: activePopover === 'shield' ? 'var(--accent-soft)' : 'transparent',
            color: shieldPaused
              ? 'var(--text-muted)'
              : isWeb && !isHttps
                ? 'var(--amber)'
                : 'var(--accent-text)',
          }}
        >
          {shieldPaused ? (
            <ShieldOff className="w-3.5 h-3.5 shrink-0" />
          ) : isWeb && !isHttps ? (
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Shield className="w-3.5 h-3.5 shrink-0" />
          )}

          {isWeb && isHttps && (
            <Lock
              className="w-3 h-3 shrink-0"
              style={{ color: upgradedFromHttp ? 'var(--success)' : 'var(--text-muted)' }}
            />
          )}

          {blockedCount > 0 && (
            <span
              className="font-mono-tabular text-[11px] font-semibold px-1 rounded"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-text)',
              }}
            >
              {blockedCount}
            </span>
          )}
        </button>

        <input
          ref={addressInputRef}
          type="text"
          value={addressDraft}
          onChange={(e) => {
            setAddressDraft(e.target.value);
            setSuggestionIndex(-1);
          }}
          onFocus={(e) => {
            setFocused(true);
            e.currentTarget.select();
          }}
          onBlur={() => {
            setFocused(false);
            setSuggestionIndex(-1);
          }}
          onKeyDown={handleAddressKeyDown}
          onPaste={async (e) => {
            e.preventDefault();
            const clipboardData = e.clipboardData;
            const textFromEvent = clipboardData?.getData('text');
            let clipboardText = textFromEvent ? textFromEvent.trim() : null;
            if (!clipboardText) {
              clipboardText = await navigator.clipboard?.readText();
            }
            if (!clipboardText) return;
            clipboardText = clipboardText.trim();
            if (!clipboardText) return;
            const targetUrl = resolveAddressInput(clipboardText, searchEngine);
            addressInputRef.current?.blur();
            onNavigateAddress(targetUrl);
          }}
          placeholder="Search or enter address"
          aria-label="Address and search bar"
          aria-expanded={suggestions.length > 0}
          aria-controls="neel-address-suggestions"
          role="combobox"
          className="flex-1 min-w-0 bg-transparent text-[13px] outline-none font-mono-tabular"
          style={{ color: 'var(--text-primary)' }}
        />

        {/* Text-Only indicator (shown when Low-Bandwidth mode is active; click to disable) */}
        {lowBandwidth && (
          <button
            type="button"
            onClick={onToggleLowBandwidth}
            title="Low-Bandwidth Text-Only Mode active — click to restore media"
            aria-label="Low-Bandwidth Text-Only Mode active. Click to disable."
            className="flex items-center gap-1 h-6 px-2 rounded text-[11.5px] font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap hover:opacity-90"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-text)',
            }}
          >
            <Feather className="w-3 h-3 shrink-0" />
            <span>Text-Only</span>
          </button>
        )}

        {/* Reader View button (shown ONLY when extracted article is available) */}
        {readerAvailable && (
          <button
            type="button"
            onClick={onToggleReader}
            title={activeTab.readerMode ? 'Exit Reader View' : 'Enter Reader View'}
            aria-label="Toggle Reader View"
            className="flex items-center gap-1 h-6 px-2 rounded text-[11.5px] font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            style={{
              backgroundColor: activeTab.readerMode ? 'var(--accent)' : 'var(--bg-surface)',
              color: activeTab.readerMode ? 'var(--accent-fg)' : 'var(--text-secondary)',
            }}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reader</span>
          </button>
        )}

        {/* Bookmark Star */}
        {isWeb && (
          <button
            type="button"
            onClick={onToggleBookmark}
            title={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this page'}
            className="flex items-center justify-center w-6 h-6 rounded hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0 transition-colors"
            style={{ color: isBookmarked ? 'var(--accent-text)' : 'var(--text-muted)' }}
          >
            <Star className="w-3.5 h-3.5" fill={isBookmarked ? 'currentColor' : 'none'} />
          </button>
        )}

        {/* Inline Search Engine Picker */}
        <SearchEnginePicker
          value={searchEngine}
          open={activePopover === 'search-engine'}
          onOpenChange={(nextOpen) => onSetActivePopover(nextOpen ? 'search-engine' : 'none')}
          onChange={onChangeSearchEngine}
          variant="toolbar"
        />
      </form>

      {/* Instant answers (math, conversions, definitions) */}
      {focused && instantSuggestions.length > 0 && (
        <div
          id="neel-address-suggestions"
          role="listbox"
          aria-label="Address suggestions"
          className="absolute left-2 right-2 top-[46px] rounded-lg p-1 shadow-lg border z-50"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {instantSuggestions.map((suggestion, index) => (
            <button
              key={`instant-${index}`}
              type="button"
              role="option"
              aria-selected={index === suggestionIndex}
              onMouseDown={(e) => {
                e.preventDefault();
                chooseSuggestion(suggestion);
              }}
              onMouseEnter={() => setSuggestionIndex(index)}
              className={`flex items-center gap-2.5 w-full px-2.5 py-1.5 rounded-md text-left cursor-pointer ${
                index === suggestionIndex ? 'bg-[var(--bg-surface-hover)]' : ''
              }`}
              style={{ color: 'var(--text-primary)' }}
            >
              <Calculator
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: 'var(--accent-text)' }}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium truncate">{suggestion.title}</span>
                <span
                  className="block text-[10.5px] truncate font-mono-tabular"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Instant answer
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Local (history/bookmark) address suggestions — pure client-side. */}
      {focused && suggestions.length > 0 && (
        <div
          id="neel-address-suggestions"
          role="listbox"
          aria-label="Address suggestions"
          className="absolute left-2 right-2 top-[46px] rounded-lg p-1 shadow-lg border z-50"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
          }}
        >
          {suggestions.map((suggestion, index) => (
            <button
              key={`${suggestion.kind}-${suggestion.url}`}
              type="button"
              role="option"
              aria-selected={index === suggestionIndex - instantSuggestions.length}
              onMouseDown={(e) => {
                // Keep input focus until the choice is applied.
                e.preventDefault();
                chooseSuggestion(suggestion);
              }}
              onMouseEnter={() => setSuggestionIndex(instantSuggestions.length + index)}
              className={`flex items-center gap-2.5 w-full px-2.5 py-1.5 rounded-md text-left cursor-pointer ${
                suggestionIndex >= instantSuggestions.length &&
                suggestionIndex - instantSuggestions.length === index
                  ? 'bg-[var(--bg-surface-hover)]'
                  : ''
              }`}
              style={{ color: 'var(--text-primary)' }}
            >
              {suggestion.kind === 'bookmark' ? (
                <Bookmark
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: 'var(--accent-text)' }}
                />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium truncate">{suggestion.title}</span>
                <span
                  className="block text-[10.5px] truncate font-mono-tabular"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {suggestion.url}
                </span>
              </span>
              <span
                className="text-[9.5px] uppercase tracking-wide shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                {suggestion.kind}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Bookmarks Shortcut */}
      <button
        type="button"
        onClick={() => onOpenInternalRoute(INTERNAL_ROUTES.BOOKMARKS)}
        title="Bookmarks (neel://bookmarks)"
        aria-label="Open Bookmarks"
        className="flex items-center justify-center w-8 h-8 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
        style={{
          color:
            activeTab.url === INTERNAL_ROUTES.BOOKMARKS
              ? 'var(--accent-text)'
              : 'var(--text-secondary)',
        }}
      >
        <Bookmark className="w-4 h-4" />
      </button>

      {/* Downloads Shortcut */}
      <button
        type="button"
        onClick={() => onSetActivePopover(activePopover === 'downloads' ? 'none' : 'downloads')}
        title={`Downloads (${activeDownloads > 0 ? `${activeDownloads} active` : 'Ctrl+J'})`}
        aria-label="Open Downloads"
        aria-expanded={activePopover === 'downloads'}
        className="relative flex items-center justify-center w-8 h-8 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
        style={{
          backgroundColor:
            activePopover === 'downloads' ? 'var(--bg-surface-hover)' : 'transparent',
          color: activeDownloads > 0 ? 'var(--accent-text)' : 'var(--text-secondary)',
        }}
      >
        <Download className="w-4 h-4" />
        {activeDownloads > 0 && (
          <span
            className="absolute top-1 right-1 min-w-[13px] h-[13px] px-0.5 rounded-full text-[9px] font-semibold flex items-center justify-center font-mono-tabular"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            {activeDownloads > 9 ? '9+' : activeDownloads}
          </span>
        )}
      </button>

      {/* Sidebar Quick Access */}
      <button
        type="button"
        onClick={onToggleSidebar}
        title="Quick Access (bookmarks, history, downloads)"
        aria-label="Open Quick Access sidebar"
        className="flex items-center justify-center w-8 h-8 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer shrink-0"
        style={{ color: 'var(--text-secondary)' }}
      >
        <ChevronRight className="w-4 h-4" />
      </button>

      {/* ⋮ Browser Menu */}
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => onSetActivePopover(activePopover === 'menu' ? 'none' : 'menu')}
          title="Browser menu"
          aria-label="Browser menu"
          aria-expanded={activePopover === 'menu'}
          className="flex items-center justify-center w-8 h-8 rounded-md transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer"
          style={{
            backgroundColor: activePopover === 'menu' ? 'var(--bg-surface-hover)' : 'transparent',
            color: 'var(--text-primary)',
          }}
        >
          <MoreVertical className="w-4 h-4" />
        </button>

        {activePopover === 'menu' && (
          <div
            role="menu"
            className="absolute right-0 top-10 w-60 rounded-lg p-1.5 shadow-lg border z-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onNewTab(false);
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Plus className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>New Tab</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onToggleTabSwitcher();
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Layout className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Switch tab</span>
              <span
                className="text-[10.5px] font-mono-tabular"
                style={{ color: 'var(--text-muted)' }}
              >
                Ctrl+Shift+A
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onNewTab(true);
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <EyeOff className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
              <span>New Private Tab</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onToggleSplitView();
                onSetActivePopover('none');
              }}
              className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                <Columns2
                  className="w-3.5 h-3.5"
                  style={{ color: isSplitActive ? 'var(--accent-text)' : 'var(--text-muted)' }}
                />
                <span>{isSplitActive ? 'Exit Split View' : 'Split View'}</span>
              </span>
              <span
                className="text-[10.5px] font-mono-tabular"
                style={{ color: 'var(--text-muted)' }}
              >
                Alt+S
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onToggleMuteTab();
                onSetActivePopover('none');
              }}
              className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                {activeTab.isMuted ? (
                  <Volume2 className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                )}
                <span>{activeTab.isMuted ? 'Unmute Tab' : 'Mute Tab'}</span>
              </span>
              <span
                className="text-[10.5px] font-mono-tabular"
                style={{ color: 'var(--text-muted)' }}
              >
                Alt+M
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onReopenClosedTab();
                onSetActivePopover('none');
              }}
              className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                <Undo2 className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Reopen closed tab</span>
              </span>
              <span
                className="text-[10.5px] font-mono-tabular"
                style={{ color: 'var(--text-muted)' }}
              >
                Ctrl+Shift+T
              </span>
            </button>

            {isWeb && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCopyCleanLink();
                  onSetActivePopover('none');
                }}
                className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <Link2Off className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Copy clean link</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onAddToReadingList();
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Clock className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Add to reading list</span>
            </button>

            {isWeb && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSavePageAsHtml();
                  onSetActivePopover('none');
                }}
                className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <Download className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Save page as HTML</span>
              </button>
            )}

            {isWeb && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onTogglePictureInPicture();
                  onSetActivePopover('none');
                }}
                className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <Maximize2 className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Picture-in-Picture</span>
              </button>
            )}

            {isWeb && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onSavePassword();
                  onSetActivePopover('none');
                }}
                className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <Key className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Save password</span>
              </button>
            )}
            {isWeb && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onGeneratePassword();
                  onSetActivePopover('none');
                }}
                className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <Key className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Generate password</span>
              </button>
            )}
            {isWeb && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleForceDarkMode();
                  onSetActivePopover('none');
                }}
                className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <Moon className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Force dark mode</span>
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenCollections();
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Layers className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Collections</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenNotes();
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <StickyNote className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Notes</span>
            </button>

            <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenInternalRoute(INTERNAL_ROUTES.BOOKMARKS);
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Bookmark className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Bookmarks</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenReadingList();
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Clock className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Reading list</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenInternalRoute(INTERNAL_ROUTES.HISTORY);
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Clock className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>History</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenInternalRoute(INTERNAL_ROUTES.DOWNLOADS);
                onSetActivePopover('none');
              }}
              className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                <Download className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                <span>Downloads</span>
              </span>
              <span
                className="text-[10.5px] font-mono-tabular"
                style={{ color: 'var(--text-muted)' }}
              >
                Ctrl+J
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenInternalRoute(INTERNAL_ROUTES.SETTINGS);
                onSetActivePopover('none');
              }}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Settings className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Settings</span>
            </button>

            <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

            <button
              type="button"
              role="menuitem"
              onClick={() => onSetActivePopover('memory')}
              className="flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <Cpu className="w-3.5 h-3.5" style={{ color: 'var(--accent-text)' }} />
              <span>Memory &amp; Tab Sleep</span>
            </button>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={lowBandwidth}
              onClick={() => {
                onToggleLowBandwidth();
                onSetActivePopover('none');
              }}
              className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-primary)' }}
            >
              <span className="flex items-center gap-2.5">
                <Feather
                  className="w-3.5 h-3.5"
                  style={{ color: lowBandwidth ? 'var(--accent-text)' : 'var(--text-muted)' }}
                />
                <span>Low-Bandwidth Text</span>
              </span>
              <span
                className="text-[11px] font-mono-tabular"
                style={{ color: lowBandwidth ? 'var(--accent-text)' : 'var(--text-muted)' }}
              >
                {lowBandwidth ? 'On' : 'Off'}
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onBurnSession();
                onSetActivePopover('none');
              }}
              className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-md text-xs font-medium text-left hover:bg-[var(--danger-soft)] cursor-pointer"
              style={{ color: 'var(--danger)' }}
            >
              <span className="flex items-center gap-2.5">
                <Flame className="w-3.5 h-3.5" />
                <span>Burn Session</span>
              </span>
              <span className="text-[10.5px] font-mono-tabular opacity-75">Alt+B</span>
            </button>

            <div className="my-1.5 border-t" style={{ borderColor: 'var(--border-subtle)' }} />

            {/* System / Light / Dark Theme Toggle */}
            <div className="px-2 py-1">
              <div
                className="text-[11px] font-medium mb-1.5 px-1"
                style={{ color: 'var(--text-muted)' }}
              >
                Theme
              </div>
              <div
                className="grid grid-cols-3 gap-1 p-0.5 rounded-md border"
                style={{
                  backgroundColor: 'var(--bg-chrome)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {(
                  [
                    { id: 'system', label: 'System', Icon: Monitor },
                    { id: 'light', label: 'Light', Icon: Sun },
                    { id: 'dark', label: 'Dark', Icon: Moon },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const selected = themePreference === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSetTheme(id)}
                      className="flex items-center justify-center gap-1 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: selected ? 'var(--bg-surface)' : 'transparent',
                        color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Subtle bottom loading progress bar */}
      {activeTab.status === 'loading' && (
        <div
          aria-hidden="true"
          className="absolute bottom-0 left-0 right-0 h-[2px] overflow-hidden pointer-events-none"
        >
          <div
            className="h-full w-2/3 animate-pulse"
            style={{ backgroundColor: 'var(--accent)' }}
          />
        </div>
      )}
    </header>
  );
}
