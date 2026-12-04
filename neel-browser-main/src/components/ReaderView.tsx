import { useState } from 'react';
import { Globe, Minus, Plus } from 'lucide-react';
import type { ReaderArticle } from '../types/browser';

interface ReaderViewProps {
  article: ReaderArticle;
  blockedCount: number;
  onExitReader: () => void;
}

export function ReaderView({ article, blockedCount, onExitReader }: ReaderViewProps) {
  const [fontStyle, setFontStyle] = useState<'serif' | 'sans'>('serif');
  const [fontSize, setFontSize] = useState<number>(18);

  return (
    <div className="h-full overflow-y-auto" style={{ backgroundColor: 'var(--bg-canvas)' }}>
      <div
        className="sticky top-0 z-10 flex items-center justify-between gap-4 px-6 py-2 border-b"
        style={{
          backgroundColor: 'var(--bg-chrome)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="flex items-center gap-2 text-xs min-w-0 truncate"
          style={{ color: 'var(--text-muted)' }}
        >
          <span className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
            Reader View
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">{article.siteName}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular whitespace-nowrap">
            {article.readingTimeMinutes} min read
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className="flex items-center p-0.5 rounded-md border text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => setFontStyle('serif')}
              className="px-2 py-0.5 rounded font-serif-reader cursor-pointer"
              style={{
                backgroundColor: fontStyle === 'serif' ? 'var(--accent-soft)' : 'transparent',
                color: fontStyle === 'serif' ? 'var(--accent-text)' : 'var(--text-muted)',
              }}
            >
              Serif
            </button>
            <button
              type="button"
              onClick={() => setFontStyle('sans')}
              className="px-2 py-0.5 rounded cursor-pointer"
              style={{
                backgroundColor: fontStyle === 'sans' ? 'var(--accent-soft)' : 'transparent',
                color: fontStyle === 'sans' ? 'var(--accent-text)' : 'var(--text-muted)',
              }}
            >
              Sans
            </button>
          </div>

          <div
            className="flex items-center rounded-md border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.max(14, s - 2))}
              aria-label="Decrease font size"
              className="flex items-center justify-center w-7 h-7 hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Minus className="w-3 h-3" />
            </button>
            <span
              className="font-mono-tabular text-[11px] px-1.5"
              style={{ color: 'var(--text-muted)' }}
            >
              {fontSize}
            </span>
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.min(24, s + 2))}
              aria-label="Increase font size"
              className="flex items-center justify-center w-7 h-7 hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={onExitReader}
            className="flex items-center gap-1 h-7 px-2.5 rounded-md border text-xs cursor-pointer hover:bg-[var(--bg-surface-hover)] whitespace-nowrap"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <Globe className="w-3 h-3" />
            <span>Original page</span>
          </button>
        </div>
      </div>

      <article
        className={`max-w-[68ch] mx-auto px-6 py-12 ${
          fontStyle === 'serif' ? 'font-serif-reader' : ''
        }`}
        style={{ fontSize: `${fontSize}px`, lineHeight: 1.72 }}
      >
        <header className="mb-8 pb-6 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <div
            className="text-xs font-sans mb-3 flex flex-wrap items-center gap-2"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{article.siteName}</span>
            {article.byline && (
              <>
                <span aria-hidden="true">·</span>
                <span>{article.byline}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{blockedCount} trackers stripped</span>
          </div>

          <h1
            className="font-display font-bold text-3xl leading-tight tracking-tight mb-3"
            style={{ color: 'var(--text-primary)', textWrap: 'balance' }}
          >
            {article.title}
          </h1>

          {article.excerpt && (
            <p className="text-base leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {article.excerpt}
            </p>
          )}
        </header>

        <div className="space-y-5">
          {article.blocks.map((block, index) => {
            if (block.type === 'heading') {
              return (
                <h2
                  key={index}
                  className="font-display font-semibold text-xl mt-7 tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {block.text}
                </h2>
              );
            }
            if (block.type === 'paragraph') {
              return (
                <p key={index} style={{ color: 'var(--text-primary)' }}>
                  {block.text}
                </p>
              );
            }
            if (block.type === 'blockquote') {
              return (
                <blockquote
                  key={index}
                  className="my-5 px-5 py-4 rounded-md border italic"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {block.text}
                </blockquote>
              );
            }
            if (block.type === 'list') {
              const ListTag = block.ordered ? 'ol' : 'ul';
              return (
                <ListTag
                  key={index}
                  className={`pl-6 space-y-2 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
                  style={{ color: 'var(--text-primary)' }}
                >
                  {block.items.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ListTag>
              );
            }
            if (block.type === 'code') {
              return (
                <pre
                  key={index}
                  className="p-4 rounded-md border overflow-x-auto text-[13px] font-mono-tabular"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <code>{block.text}</code>
                </pre>
              );
            }
            if (block.type === 'image') {
              return (
                <figure key={index} className="my-7">
                  <img
                    src={block.src}
                    alt={block.alt || article.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="max-w-full h-auto rounded-md border mx-auto"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  />
                </figure>
              );
            }
            return null;
          })}
        </div>
      </article>
    </div>
  );
}
