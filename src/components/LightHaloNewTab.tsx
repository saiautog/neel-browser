import { useState } from 'react';
import type { FormEvent } from 'react';
import { EyeOff, Search } from 'lucide-react';
import type { HaloColor, SearchEngineId } from '../types/browser';
import { SearchEnginePicker } from './SearchEnginePicker';

interface LightHaloNewTabProps {
  haloColor: HaloColor;
  isPrivate: boolean;
  searchEngine: SearchEngineId;
  onChangeSearchEngine: (engine: SearchEngineId) => void;
  onSubmitSearchOrUrl: (input: string) => void;
}

interface PerimeterMote {
  id: string;
  size: number;
  positionClass: string;
  driftClass: string;
  duration: string;
  delay: string;
}

/* 8 delicate glowing motes distributed smoothly around the search bar perimeter */
const PERIMETER_MOTES: PerimeterMote[] = [
  {
    id: 'mote-top-left',
    size: 5,
    positionClass: '-top-5 left-[11%]',
    driftClass: 'halo-mote-drift-up',
    duration: '4.5s',
    delay: '-0.6s',
  },
  {
    id: 'mote-top-mid-left',
    size: 4,
    positionClass: '-top-7 left-[36%]',
    driftClass: 'halo-mote-drift-arc',
    duration: '5.1s',
    delay: '-2.3s',
  },
  {
    id: 'mote-top-mid-right',
    size: 5,
    positionClass: '-top-6 right-[28%]',
    driftClass: 'halo-mote-drift-up',
    duration: '4.8s',
    delay: '-1.4s',
  },
  {
    id: 'mote-top-right',
    size: 4,
    positionClass: '-top-4 right-[9%]',
    driftClass: 'halo-mote-drift-side',
    duration: '5.4s',
    delay: '-3.2s',
  },
  {
    id: 'mote-side-left',
    size: 5,
    positionClass: 'top-1/2 -left-6 -translate-y-1/2',
    driftClass: 'halo-mote-drift-side',
    duration: '4.9s',
    delay: '-1.9s',
  },
  {
    id: 'mote-side-right',
    size: 4,
    positionClass: 'top-1/2 -right-6 -translate-y-1/2',
    driftClass: 'halo-mote-drift-arc',
    duration: '5.7s',
    delay: '-4.0s',
  },
  {
    id: 'mote-bottom-left',
    size: 4,
    positionClass: '-bottom-5 left-[22%]',
    driftClass: 'halo-mote-drift-down',
    duration: '5.3s',
    delay: '-2.8s',
  },
  {
    id: 'mote-bottom-right',
    size: 5,
    positionClass: '-bottom-5 right-[19%]',
    driftClass: 'halo-mote-drift-down',
    duration: '4.6s',
    delay: '-0.9s',
  },
];

export function LightHaloNewTab({
  haloColor,
  isPrivate,
  searchEngine,
  onChangeSearchEngine,
  onSubmitSearchOrUrl,
}: LightHaloNewTabProps) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const isTyping = query.trim().length > 0;
  const isEnergized = focused || isTyping || pickerOpen;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) return;
    onSubmitSearchOrUrl(clean);
  };

  return (
    <div
      data-halo={haloColor}
      data-active={isEnergized ? 'true' : 'false'}
      data-typing={isTyping ? 'true' : 'false'}
      className="halo-stage relative h-full w-full flex flex-col items-center justify-center overflow-hidden px-6 select-none"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      {/* Single Centered Search Bar Surrounded by a Living, Breathing Halo */}
      <div className="relative w-full max-w-[580px]">
        <div className="relative">
          {/* Layer 1: Outer Ambient Aura (wide soft radial glow + blur-2xl, breathing scale 0.97 -> 1.04) */}
          <div
            aria-hidden="true"
            className="halo-aura-wrap pointer-events-none absolute -inset-x-16 -inset-y-12"
          >
            <div className="halo-aura-glow w-full h-full rounded-full blur-2xl" />
          </div>

          {/* Layer 2: Inner Luminous Ring (tight blurred gradient halo hugging the search bar border) */}
          <div
            aria-hidden="true"
            className="halo-ring-wrap pointer-events-none absolute -inset-1.5"
          >
            <div className="halo-ring-glow w-full h-full rounded-full blur-md" />
          </div>

          {/* Layer 3: 8 Delicate Floating Glowing Motes Drifting Around the Search Bar Perimeter */}
          <div
            aria-hidden="true"
            className="halo-motes-layer pointer-events-none absolute inset-0"
          >
            {PERIMETER_MOTES.map((mote) => (
              <span
                key={mote.id}
                className={`absolute ${mote.positionClass}`}
              >
                <span
                  className={`halo-mote block ${mote.driftClass}`}
                  style={{
                    width: mote.size,
                    height: mote.size,
                    animationDuration: mote.duration,
                    animationDelay: mote.delay,
                  }}
                />
              </span>
            ))}
          </div>

          {/* Layer 4: Search Bar Container with Soft Edge Illumination & Reactive Focus Border */}
          <form onSubmit={handleSubmit} className="relative z-20">
            <div
              className="halo-search-shell flex items-center h-13 rounded-full pl-5 pr-2.5 gap-3"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: `1px solid ${
                  isEnergized ? 'var(--halo-border-active)' : 'var(--halo-border)'
                }`,
                boxShadow: isEnergized
                  ? 'var(--halo-edge-shadow-active)'
                  : 'var(--halo-edge-shadow)',
              }}
            >
              <Search
                className="w-4 h-4 shrink-0 transition-colors duration-200"
                style={{
                  color: isEnergized ? 'var(--halo-icon-active)' : 'var(--text-muted)',
                }}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                placeholder={
                  isPrivate
                    ? 'Search privately or enter an address...'
                    : 'Search or enter an address...'
                }
                aria-label="New Tab search bar"
                autoFocus
                className="flex-1 min-w-0 bg-transparent text-[15px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <SearchEnginePicker
                value={searchEngine}
                open={pickerOpen}
                onOpenChange={setPickerOpen}
                onChange={onChangeSearchEngine}
                variant="newtab"
                manageOutsideClick
              />
            </div>
          </form>
        </div>

        {isPrivate && (
          <div
            className="absolute top-full left-0 right-0 z-10 flex items-center justify-center gap-1.5 text-xs mt-7"
            style={{ color: 'var(--text-muted)' }}
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Private tab · History is not recorded</span>
          </div>
        )}
      </div>
    </div>
  );
}
