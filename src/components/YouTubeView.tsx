import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Play, Search, Shield } from 'lucide-react';
import type { YouTubePageData } from '../types/browser';

interface YouTubeViewProps {
  data: YouTubePageData;
  isMuted?: boolean;
  onNavigateUrl: (url: string) => void;
}

const YOUTUBE_TOPICS = [
  { label: 'Featured', query: '' },
  { label: 'Technology', query: 'technology documentary' },
  { label: 'Music', query: 'live music sessions' },
  { label: 'Science', query: 'science space documentary' },
  { label: 'Gaming', query: 'gaming highlights' },
  { label: 'News', query: 'world news today' },
];

export function YouTubeView({ data, isMuted = false, onNavigateUrl }: YouTubeViewProps) {
  const [searchDraft, setSearchDraft] = useState(data.query || '');
  const playerRef = useRef<HTMLIFrameElement | null>(null);

  const syncPlayerMute = useCallback((muted: boolean) => {
    try {
      playerRef.current?.contentWindow?.postMessage(
        JSON.stringify({
          event: 'command',
          func: muted ? 'mute' : 'unMute',
          args: [],
        }),
        '*',
      );
    } catch {
      // Ignore cross-origin frame timing errors
    }
  }, []);

  useEffect(() => {
    syncPlayerMute(isMuted);
  }, [isMuted, syncPlayerMute]);

  useEffect(() => {
    setSearchDraft(data.query || '');
  }, [data.query]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = searchDraft.trim();
    if (!q) return;
    onNavigateUrl(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`);
  };

  return (
    <div className="h-full overflow-y-auto" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
        {/* Privacy-Enhanced YouTube Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <Shield className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
            <span>
              Web Preview · Privacy playback via youtube-nocookie.com (Full YouTube &amp; Google
              Sign-In run natively in the Desktop app)
            </span>
          </div>

          <form onSubmit={handleSearch} className="flex items-center gap-2 w-full sm:w-80">
            <div
              className="flex items-center flex-1 h-8 rounded-md px-2.5 gap-2 border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search YouTube privately..."
                aria-label="Search YouTube"
                className="flex-1 min-w-0 bg-transparent text-xs outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
            <button
              type="submit"
              className="h-8 px-3 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              Search
            </button>
          </form>
        </div>

        {/* Interactive Topic Filters on Catalog View */}
        {data.kind === 'catalog' && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {YOUTUBE_TOPICS.map((topic) => {
              const active = (data.query || '') === topic.query;
              return (
                <button
                  key={topic.label}
                  type="button"
                  onClick={() =>
                    onNavigateUrl(
                      topic.query
                        ? `https://www.youtube.com/results?search_query=${encodeURIComponent(topic.query)}`
                        : 'https://www.youtube.com/',
                    )
                  }
                  className="h-7 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--bg-surface)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                  }}
                >
                  {topic.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Watch Mode: youtube-nocookie.com Embed Player */}
        {data.kind === 'watch' && data.videoId && (
          <div className="space-y-4">
            <div
              className="w-full aspect-video rounded-lg overflow-hidden border bg-black"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <iframe
                ref={playerRef}
                key={data.videoId}
                title={data.title}
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(data.videoId)}?rel=0&modestbranding=1&enablejsapi=1`}
                onLoad={() => {
                  if (isMuted) syncPlayerMute(true);
                }}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="w-full h-full border-0"
              />
            </div>
            <div>
              <h1
                className="font-display font-bold text-xl leading-snug"
                style={{ color: 'var(--text-primary)' }}
              >
                {data.title}
              </h1>
              {data.channel && (
                <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                  {data.channel}
                </div>
              )}
              {data.description && (
                <p
                  className="text-sm mt-3 leading-relaxed max-w-3xl"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {data.description}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Catalog / Related Videos Grid */}
        {data.items.length > 0 ? (
          <section className="space-y-3">
            <h2
              className="font-display font-semibold text-sm"
              style={{ color: 'var(--text-primary)' }}
            >
              {data.kind === 'watch'
                ? 'Related videos'
                : data.query
                  ? `Results for "${data.query}"`
                  : 'Featured videos'}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.items.map((video) => (
                <button
                  key={video.videoId}
                  type="button"
                  onClick={() =>
                    onNavigateUrl(`https://www.youtube.com/watch?v=${video.videoId}`)
                  }
                  className="group flex flex-col rounded-lg border overflow-hidden text-left transition-colors hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="relative aspect-video w-full bg-slate-900 overflow-hidden">
                    <img
                      src={video.thumbnail}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="flex items-center justify-center w-10 h-10 rounded-full bg-black/70 text-white">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </span>
                    </span>
                    {video.duration && (
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-white font-mono-tabular text-[10.5px]">
                        {video.duration}
                      </span>
                    )}
                  </div>
                  <div className="p-3">
                    <div
                      className="text-xs font-semibold line-clamp-2 leading-snug mb-1"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {video.title}
                    </div>
                    <div
                      className="text-[11px] truncate"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <span>{video.channel}</span>
                      {video.views && (
                        <>
                          <span className="mx-1" aria-hidden="true">
                            ·
                          </span>
                          <span>{video.views}</span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ) : (
          data.kind === 'catalog' && (
            <div
              className="p-6 rounded-lg border text-center text-xs"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              Enter a search query above or paste a YouTube video link to watch via
              youtube-nocookie.com.
            </div>
          )
        )}
      </div>
    </div>
  );
}
