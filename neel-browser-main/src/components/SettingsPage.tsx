import { useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  HardDriveDownload,
  Loader2,
  Monitor,
  Moon,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BrowserSettings,
  SearchEngineId,
  TabPosition,
  ThemePreference,
  SavedPassword,
} from '../types/browser';
import { HALO_COLOR_OPTIONS, MIN_TAB_WIDTH_RANGE, SEARCH_ENGINES } from '../utils/browserHelpers';
import {
  checkForUpdates,
  CURRENT_VERSION,
  openReleasePage,
  type ReleaseInfo,
} from '../utils/updates';
import { ModernSelect } from './ModernSelect';
import type { ModernSelectOption } from './ModernSelect';
import { SearchEngineLogo } from './SearchEngineLogo';

interface SettingsPageProps {
  settings: BrowserSettings;
  onUpdateSettings: (patch: Partial<BrowserSettings>) => void;
  onRemoveDisabledHost: (hostname: string) => void;
  passwords: SavedPassword[];
  onAddPassword: (password: Omit<SavedPassword, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onRemovePassword: (id: string) => void;
}

type SettingsSectionId = 'appearance' | 'privacy' | 'search-memory' | 'downloads' | 'desktop';

const SECTION_NAV: { id: SettingsSectionId; label: string; Icon: typeof Palette }[] = [
  { id: 'appearance', label: 'Appearance', Icon: Palette },
  { id: 'privacy', label: 'Privacy & Shield', Icon: Shield },
  { id: 'search-memory', label: 'Search & Memory', Icon: SlidersHorizontal },
  { id: 'downloads', label: 'Downloads', Icon: Download },
  { id: 'desktop', label: 'Desktop App', Icon: HardDriveDownload },
];

const ENGINE_DOMAIN_HINTS: Record<SearchEngineId, string> = {
  duckduckgo: 'duckduckgo.com',
  brave: 'search.brave.com',
  startpage: 'startpage.com',
  ecosia: 'ecosia.org',
  qwant: 'qwant.com',
  kagi: 'kagi.com',
  google: 'google.com',
  bing: 'bing.com',
  yahoo: 'search.yahoo.com',
  perplexity: 'perplexity.ai',
  wikipedia: 'en.wikipedia.org',
  youtube: 'youtube.com',
};

const GROUP_LABELS: Record<'privacy' | 'general' | 'specialized', string> = {
  privacy: 'Privacy-First',
  general: 'General Web',
  specialized: 'Knowledge & Media',
};

const SEARCH_ENGINE_OPTIONS: ModernSelectOption<SearchEngineId>[] = SEARCH_ENGINES.map(
  (engine) => ({
    value: engine.id,
    label: engine.label,
    hint: ENGINE_DOMAIN_HINTS[engine.id],
    group: GROUP_LABELS[engine.group],
    icon: <SearchEngineLogo engine={engine.id} size={16} />,
  }),
);

const SLEEP_OPTIONS: ModernSelectOption<number>[] = [
  { value: 0, label: 'Off', hint: 'Keep all background tabs awake' },
  { value: 0.25, label: '15 seconds', hint: 'Quick demo interval' },
  { value: 1, label: '1 minute', hint: 'Aggressive memory savings' },
  { value: 5, label: '5 minutes', hint: 'Recommended balance' },
  { value: 15, label: '15 minutes', hint: 'Light background cleanup' },
  { value: 30, label: '30 minutes', hint: 'Sleep only long-idle tabs' },
];

const DOWNLOAD_TOGGLES = [
  {
    key: 'blockDangerousDownloads',
    title: 'Block dangerous downloads',
    desc: 'Executable and script files (.exe, .bat, .js, archives with code, ...) are blocked until you choose “Keep anyway”.',
  },
  {
    key: 'askWhereToSave',
    title: 'Ask where to save each file',
    desc: 'Show a save-location picker for every download instead of using the default download folder.',
  },
  {
    key: 'autoOpenDownloads',
    title: 'Open files when downloads complete',
    desc: 'Automatically open a finished download when it is safe to preview (native app opens the file; web mode opens a preview tab for documents, images, and text).',
  },
] as const;

const PRIVACY_TOGGLES = [
  {
    key: 'shieldEnabled',
    title: 'Neel Shield ad & tracker blocker',
    desc: 'Blocks ad networks, analytics beacons, social pixels, and fingerprinting scripts.',
  },
  {
    key: 'httpsOnly',
    title: 'HTTPS-Only mode',
    desc: 'Upgrades HTTP links to encrypted HTTPS and warns before allowing plain HTTP.',
  },
  {
    key: 'cosmeticBlocking',
    title: 'Cosmetic ad-slot hiding',
    desc: 'Collapses empty ad frames and sponsored containers with lightweight CSS rules.',
  },
  {
    key: 'stripTrackingParams',
    title: 'Strip tracking URL parameters',
    desc: 'Removes utm_*, fbclid, gclid, msclkid, and campaign identifiers from links.',
  },
  {
    key: 'lowBandwidth',
    title: 'Low-bandwidth text-only mode',
    desc: 'Skips images, video, and heavy stylesheets to load pages as fast, clean text.',
  },
] as const;

export function SettingsPage({
  settings,
  onUpdateSettings,
  onRemoveDisabledHost,
  passwords,
  onAddPassword,
  onRemovePassword,
}: SettingsPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('appearance');
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateRelease, setUpdateRelease] = useState<ReleaseInfo | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateChecked, setUpdateChecked] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const appearanceRef = useRef<HTMLElement | null>(null);
  const privacyRef = useRef<HTMLElement | null>(null);
  const searchMemoryRef = useRef<HTMLElement | null>(null);
  const downloadsRef = useRef<HTMLElement | null>(null);
  const desktopRef = useRef<HTMLElement | null>(null);
  const [newPasswordHost, setNewPasswordHost] = useState('');
  const [newPasswordUser, setNewPasswordUser] = useState('');
  const [newPasswordPass, setNewPasswordPass] = useState('');

  const jumpToSection = (sectionId: SettingsSectionId) => {
    setActiveSection(sectionId);
    const refMap: Record<SettingsSectionId, React.RefObject<HTMLElement | null>> = {
      appearance: appearanceRef,
      privacy: privacyRef,
      'search-memory': searchMemoryRef,
      downloads: downloadsRef,
      desktop: desktopRef,
    };
    refMap[sectionId].current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCheckUpdates = async () => {
    setUpdateChecking(true);
    setUpdateError(null);
    setUpdateChecked(false);
    try {
      const result = await checkForUpdates();
      setUpdateRelease(result.release);
      setUpdateAvailable(result.updateAvailable);
      setUpdateChecked(true);
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Unable to check for updates.');
    } finally {
      setUpdateChecking(false);
    }
  };

  const activeHaloOption =
    HALO_COLOR_OPTIONS.find((opt) => opt.id === settings.haloColor) ?? HALO_COLOR_OPTIONS[0];

  return (
    <div className="h-full overflow-y-auto" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="max-w-5xl mx-auto px-6 sm:px-8 py-10 pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-[224px_minmax(0,1fr)] gap-8 lg:gap-12 items-start">
          {/* Left Sticky Navigation Rail */}
          <aside className="lg:sticky lg:top-8 space-y-6">
            <div>
              <h1
                className="font-display font-bold text-2xl tracking-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                Settings
              </h1>
              <p
                className="text-[13px] mt-1 leading-relaxed"
                style={{ color: 'var(--text-muted)' }}
              >
                Appearance, privacy protection, search, and memory controls.
              </p>
            </div>

            <nav
              aria-label="Settings sections"
              className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0"
            >
              {SECTION_NAV.map(({ id, label, Icon }) => {
                const isActive = activeSection === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => jumpToSection(id)}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 text-left"
                    style={{
                      backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
                      color: isActive ? 'var(--accent-text)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Settings Content Column */}
          <div className="space-y-10 min-w-0">
            {/* Section 1: Appearance */}
            <section
              ref={appearanceRef}
              onMouseEnter={() => setActiveSection('appearance')}
              className="space-y-3.5 scroll-mt-8"
            >
              <div>
                <h2
                  className="font-display font-semibold text-base tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Appearance
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Choose your browser theme and the ambient glow palette on new tabs.
                </p>
              </div>

              <div
                className="rounded-xl border divide-y"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {/* Theme Segmented Control */}
                <div
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      Theme
                    </div>
                    <div
                      className="text-xs mt-0.5 leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Follow your system appearance or keep light or dark mode active.
                    </div>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Theme preference"
                    className="inline-flex items-center p-1 rounded-lg border self-start sm:self-auto shrink-0"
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
                      ] as { id: ThemePreference; label: string; Icon: typeof Sun }[]
                    ).map(({ id, label, Icon }) => {
                      const active = settings.theme === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => onUpdateSettings({ theme: id })}
                          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-all duration-150 whitespace-nowrap ${
                            active ? 'shadow-xs' : 'hover:text-[var(--text-primary)]'
                          }`}
                          style={{
                            backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                            color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Tab Bar Layout Position */}
                <div
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      Tab bar layout
                    </div>
                    <div
                      className="text-xs mt-0.5 leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Place open tabs across the top, bottom, or as a vertical sidebar on the left
                      or right.
                    </div>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Tab bar layout position"
                    className="inline-flex items-center p-1 rounded-lg border self-start sm:self-auto shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-chrome)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {(
                      [
                        { id: 'top', label: 'Top', Icon: PanelTop },
                        { id: 'left', label: 'Left', Icon: PanelLeft },
                        { id: 'right', label: 'Right', Icon: PanelRight },
                        { id: 'bottom', label: 'Bottom', Icon: PanelBottom },
                      ] as { id: TabPosition; label: string; Icon: typeof PanelTop }[]
                    ).map(({ id, label, Icon }) => {
                      const active = settings.tabPosition === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => onUpdateSettings({ tabPosition: id })}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-all duration-150 whitespace-nowrap ${
                            active ? 'shadow-xs' : 'hover:text-[var(--text-primary)]'
                          }`}
                          style={{
                            backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                            color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          }}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Minimum Tab Width */}
                <div className="p-5 space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        Minimum tab width
                      </div>
                      <div
                        className="text-xs mt-0.5 leading-relaxed"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Tabs shrink down to this width as more tabs open, then the tab strip scrolls
                        sideways instead of shrinking further.
                      </div>
                    </div>
                    <span
                      className="text-xs font-medium shrink-0 tabular-nums"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {settings.minTabWidthPx}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={MIN_TAB_WIDTH_RANGE.min}
                    max={MIN_TAB_WIDTH_RANGE.max}
                    step={MIN_TAB_WIDTH_RANGE.step}
                    value={settings.minTabWidthPx}
                    aria-label="Minimum tab width in pixels"
                    onChange={(event) =>
                      onUpdateSettings({ minTabWidthPx: Number(event.target.value) })
                    }
                    className="w-full accent-[var(--accent)] cursor-pointer"
                  />
                  <div
                    className="flex justify-between text-[10px] tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>{MIN_TAB_WIDTH_RANGE.min}px</span>
                    <span>{MIN_TAB_WIDTH_RANGE.max}px</span>
                  </div>
                </div>

                {/* New Tab Halo Glow Palette */}
                <div className="p-5 space-y-4" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        New Tab Halo Glow
                      </div>
                      <div
                        className="text-xs mt-0.5 leading-relaxed"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Ambient breathing aura surrounding the centered search bar on neel://newtab.
                      </div>
                    </div>
                    <span
                      className="text-xs font-medium shrink-0 hidden sm:inline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {activeHaloOption.label}
                    </span>
                  </div>

                  {/* Subtle Live Halo Preview Strip */}
                  <div
                    data-halo={settings.haloColor}
                    className="relative flex items-center justify-center h-20 rounded-lg overflow-hidden border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute w-72 h-14 rounded-full blur-xl opacity-85"
                      style={{
                        background:
                          'radial-gradient(ellipse at center, var(--halo-outer-1) 0%, var(--halo-outer-2) 55%, transparent 80%)',
                      }}
                    />
                    <div
                      className="relative flex items-center gap-2.5 w-64 h-9 px-3.5 rounded-full"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--halo-border-active)',
                        boxShadow: 'var(--halo-edge-shadow)',
                      }}
                    >
                      <Search
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: 'var(--halo-icon-active)' }}
                      />
                      <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                        Search or enter web address...
                      </span>
                    </div>
                  </div>

                  {/* Swatch Buttons */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {HALO_COLOR_OPTIONS.map((opt) => {
                      const selected = settings.haloColor === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ haloColor: opt.id })}
                          aria-pressed={selected}
                          className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap hover:bg-[var(--bg-surface-hover)]"
                          style={{
                            backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-chrome)',
                            borderColor: selected ? 'var(--accent)' : 'var(--border-subtle)',
                            color: selected ? 'var(--accent-text)' : 'var(--text-primary)',
                          }}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-4 h-4 rounded-full shrink-0"
                              style={{
                                background: `radial-gradient(circle at 35% 35%, #ffffff 0%, ${opt.swatch} 65%)`,
                                boxShadow: `0 0 10px ${opt.swatch}`,
                              }}
                            />
                            <span className="truncate">{opt.label}</span>
                          </span>
                          {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Privacy & Neel Shield */}
            <section
              ref={privacyRef}
              onMouseEnter={() => setActiveSection('privacy')}
              className="space-y-3.5 scroll-mt-8"
            >
              <div>
                <h2
                  className="font-display font-semibold text-base tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Privacy &amp; Neel Shield
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Control tracker blocking, encrypted connections, and bandwidth reduction.
                </p>
              </div>

              <div
                className="rounded-xl border divide-y"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {PRIVACY_TOGGLES.map((item) => {
                  const checked = settings[item.key];
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-6 p-5"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-sm font-medium"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {item.title}
                        </div>
                        <div
                          className="text-xs mt-0.5 leading-relaxed"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {item.desc}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className="text-xs font-medium w-7 text-right tabular-nums"
                          style={{
                            color: checked ? 'var(--accent-text)' : 'var(--text-muted)',
                          }}
                        >
                          {checked ? 'On' : 'Off'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          aria-label={item.title}
                          onClick={() => onUpdateSettings({ [item.key]: !checked })}
                          className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                          style={{
                            backgroundColor: checked ? 'var(--accent)' : 'var(--border-strong)',
                          }}
                        >
                          <span
                            className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
                              checked ? 'translate-x-5.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Per-Site Shield Overrides */}
                {settings.shieldDisabledHosts.length > 0 && (
                  <div className="p-5 space-y-3" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div>
                      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                        Sites with Neel Shield paused
                      </div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        Select a site below to restore tracker and ad protection.
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {settings.shieldDisabledHosts.map((host) => (
                        <button
                          key={host}
                          type="button"
                          onClick={() => onRemoveDisabledHost(host)}
                          title={`Re-enable Shield on ${host}`}
                          className="flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-mono-tabular transition-colors duration-150 hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-chrome)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <span>{host}</span>
                          <X className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Section 3: Search & Memory */}
            <section
              ref={searchMemoryRef}
              onMouseEnter={() => setActiveSection('search-memory')}
              className="space-y-3.5 scroll-mt-8"
            >
              <div>
                <h2
                  className="font-display font-semibold text-base tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Search &amp; Memory
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Choose your default search provider and automatic background tab sleep interval.
                </p>
              </div>

              <div
                className="rounded-xl border divide-y"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {/* Default Search Engine (Modern Custom Dropdown) */}
                <div
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      Default search engine
                    </div>
                    <div
                      className="text-xs mt-0.5 leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Used for non-URL queries in both the address bar and New Tab search bar.
                    </div>
                  </div>
                  <ModernSelect
                    value={settings.searchEngine}
                    options={SEARCH_ENGINE_OPTIONS}
                    onChange={(searchEngine) => onUpdateSettings({ searchEngine })}
                    ariaLabel="Default search engine"
                    alignMenu="up"
                    minWidthClass="w-full sm:w-[228px]"
                  />
                </div>

                {/* Auto Tab Sleep Timer (Modern Custom Dropdown) */}
                <div
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      Auto tab sleep timer
                    </div>
                    <div
                      className="text-xs mt-0.5 leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Automatically puts idle background tabs to sleep to keep memory usage low.
                    </div>
                  </div>
                  <ModernSelect
                    value={settings.autoSleepMinutes}
                    options={SLEEP_OPTIONS}
                    onChange={(autoSleepMinutes) => onUpdateSettings({ autoSleepMinutes })}
                    ariaLabel="Auto tab sleep timer"
                    alignMenu="up"
                    minWidthClass="w-full sm:w-[228px]"
                  />
                </div>
              </div>
            </section>

            {/* Section 3b: Downloads */}
            <section
              ref={downloadsRef}
              onMouseEnter={() => setActiveSection('downloads')}
              className="space-y-3.5 scroll-mt-8"
            >
              <div>
                <h2
                  className="font-display font-semibold text-base tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Downloads
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Safety checks, save location, and what happens when a file finishes downloading.
                </p>
              </div>

              <div
                className="rounded-xl border divide-y"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {DOWNLOAD_TOGGLES.map((item) => {
                  const checked = settings[item.key];
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-6 p-5"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="min-w-0">
                        <div
                          className="text-sm font-medium"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {item.title}
                        </div>
                        <div
                          className="text-xs mt-0.5 leading-relaxed"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {item.desc}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className="text-xs font-medium w-7 text-right tabular-nums"
                          style={{
                            color: checked ? 'var(--accent-text)' : 'var(--text-muted)',
                          }}
                        >
                          {checked ? 'On' : 'Off'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          aria-label={item.title}
                          onClick={() => onUpdateSettings({ [item.key]: !checked })}
                          className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                          style={{
                            backgroundColor: checked ? 'var(--accent)' : 'var(--border-strong)',
                          }}
                        >
                          <span
                            className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-xs transition-transform duration-150 ${
                              checked ? 'translate-x-5.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section 4: Native Desktop App */}
            <section
              ref={desktopRef}
              onMouseEnter={() => setActiveSection('desktop')}
              className="space-y-3.5 scroll-mt-8"
            >
              <div>
                <h2
                  className="font-display font-semibold text-base tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Native Desktop App
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Run the native desktop build or open the release page to install Windows, macOS,
                  and Linux builds.
                </p>
              </div>

              <div
                className="rounded-xl border divide-y"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      Updates
                    </div>
                    <div
                      className="text-xs mt-0.5 leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Running Neel Browser {CURRENT_VERSION}. Checks GitHub Releases for a newer
                      published version.
                    </div>
                    {updateError && (
                      <div className="text-xs mt-2" style={{ color: 'var(--danger)' }}>
                        {updateError}
                      </div>
                    )}
                    {updateChecked && !updateError && updateAvailable && updateRelease && (
                      <div className="text-xs mt-2" style={{ color: 'var(--accent-text)' }}>
                        {updateRelease.name} ({updateRelease.version}) is available.
                      </div>
                    )}
                    {updateChecked && !updateError && !updateAvailable && (
                      <div className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                        {updateRelease
                          ? `You're up to date (${updateRelease.version}).`
                          : 'No published release found yet.'}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCheckUpdates()}
                      disabled={updateChecking}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors duration-150 cursor-pointer disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--bg-chrome)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {updateChecking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>{updateChecking ? 'Checking…' : 'Check for updates'}</span>
                    </button>
                    {updateAvailable && updateRelease && (
                      <button
                        type="button"
                        onClick={() => void openReleasePage(updateRelease.url)}
                        className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-medium cursor-pointer"
                        style={{ backgroundColor: 'var(--accent)', color: '#ffffff' }}
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>View release</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Section: Passwords */}
            <section
              ref={desktopRef}
              onMouseEnter={() => setActiveSection('desktop')}
              className="space-y-3.5 scroll-mt-8"
            >
              <div>
                <h2
                  className="font-display font-semibold text-base tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Passwords
                </h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Saved login credentials. Passwords are stored locally in browser storage.
                </p>
              </div>
              <div
                className="rounded-xl border divide-y"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={newPasswordHost}
                      onChange={(e) => setNewPasswordHost(e.target.value)}
                      placeholder="Host (e.g. example.com)"
                      className="px-2 py-1.5 rounded border bg-transparent outline-none text-sm"
                      style={{ color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="text"
                      value={newPasswordUser}
                      onChange={(e) => setNewPasswordUser(e.target.value)}
                      placeholder="Username"
                      className="px-2 py-1.5 rounded border bg-transparent outline-none text-sm"
                      style={{ color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}
                    />
                    <input
                      type="password"
                      value={newPasswordPass}
                      onChange={(e) => setNewPasswordPass(e.target.value)}
                      placeholder="Password"
                      className="px-2 py-1.5 rounded border bg-transparent outline-none text-sm"
                      style={{ color: 'var(--text-primary)', borderColor: 'var(--border-subtle)' }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newPasswordHost || !newPasswordUser || !newPasswordPass) return;
                      onAddPassword({
                        host: newPasswordHost,
                        username: newPasswordUser,
                        password: newPasswordPass,
                      });
                      setNewPasswordHost('');
                      setNewPasswordUser('');
                      setNewPasswordPass('');
                    }}
                    className="w-full px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
                  >
                    Save password
                  </button>
                </div>
                {passwords.length > 0 && (
                  <div className="mt-4 space-y-1">
                    {passwords.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-2 rounded-md hover:bg-[var(--bg-surface-hover)]"
                      >
                        <div className="flex-1 min-w-0">
                          <span
                            className="text-sm font-medium truncate block"
                            style={{ color: 'var(--text-primary)' }}
                            title={p.host}
                          >
                            {p.host}
                          </span>
                          <span
                            className="text-[10px] truncate block font-mono-tabular"
                            style={{ color: 'var(--text-muted)' }}
                            title={p.username}
                          >
                            {p.username}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(p.password);
                            }}
                            className="w-6 h-6 rounded flex items-center justify-center hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                            style={{ color: 'var(--text-primary)' }}
                            title="Copy password"
                          >
                            <Copy className="w-2.5 h-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemovePassword(p.id)}
                            className="w-6 h-6 rounded flex items-center justify-center hover:bg-[var(--danger-soft)] cursor-pointer"
                            style={{ color: 'var(--danger)' }}
                            title="Remove"
                          >
                            <Trash2 className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
