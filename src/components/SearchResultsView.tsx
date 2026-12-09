import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ExternalLink, Plus, Search, ShieldAlert } from 'lucide-react';
import type { SearchFallbackData } from '../types/browser';

interface SearchResultsViewProps {
  data: SearchFallbackData;
  onSearch: (nextQuery: string) => void;
  onOpenUrl: (url: string, newTab?: boolean) => void;
}

export function SearchResultsView({ data, onSearch, onOpenUrl }: SearchResultsViewProps) {
  const [draft, setDraft] = useState(data.query);

  useEffect(() => {
    setDraft(data.query);
  }, [data.query]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onSearch(clean);
  };

  return (
    <div className="h-full overflow-y-auto" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div className="max-w-3xl mx-auto px-6 py-8">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 mb-4">
          <form onSubmit={handleSubmit} className="flex-1 min-w-0">
            <div
              className="flex items-center h-10 rounded-lg px-3 gap-2.5 border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
              }}
            >
              <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                aria-label="Refine search"
                className="flex-1 min-w-0 bg-transparent text-sm outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
              <button
                type="submit"
                className="h-7 px-3 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                Search
              </button>
            </div>
          </form>
        </div>

        {data.notice && (
          <div
            role="status"
            className="flex items-start gap-2 mb-4 px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <ShieldAlert
              className="w-3.5 h-3.5 shrink-0 mt-0.5"
              style={{ color: 'var(--accent-text)' }}
            />
            <span>{data.notice}</span>
          </div>
        )}

        <div
          className="flex flex-wrap items-center gap-2 text-xs pb-4 mb-6 border-b"
          style={{
            color: 'var(--text-muted)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <span className="font-mono-tabular">{data.results.length} results</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">{data.durationMs} ms</span>
          <span aria-hidden="true">·</span>
          <span>{data.provider}</span>
        </div>

        {data.instantSummary && (
          <div
            className="p-4 rounded-lg border mb-6"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-start justify-between gap-3 mb-1.5">
              <div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {data.instantSummary.description}
                </div>
                <h2
                  className="font-display font-semibold text-base"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {data.instantSummary.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenUrl(data.instantSummary!.url, false)}
                className="flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-text)',
                }}
              >
                <span>Open</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {data.instantSummary.extract}
            </p>
          </div>
        )}

        {data.results.length === 0 && !data.instantSummary && (
          <div className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
            No results found. Try a different query.
          </div>
        )}

        <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {data.results.map((item, idx) => (
            <article
              key={`${item.url}-${idx}`}
              className="py-4 first:pt-0"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-center justify-between gap-3 mb-1">
                <span
                  className="font-mono-tabular text-xs truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {item.displayUrl}
                </span>
                <button
                  type="button"
                  onClick={() => onOpenUrl(item.url, true)}
                  className="flex items-center gap-1 text-[11px] hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Plus className="w-3 h-3" />
                  <span>New tab</span>
                </button>
              </div>
              <h3 className="mb-1">
                <button
                  type="button"
                  onClick={() => onOpenUrl(item.url, false)}
                  className="font-display font-semibold text-[15.5px] text-left hover:underline underline-offset-4 cursor-pointer leading-snug"
                  style={{ color: 'var(--accent-text)' }}
                >
                  {item.title}
                </button>
              </h3>
              <p
                className="text-[13.5px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {item.snippet}
              </p>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
