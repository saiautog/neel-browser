import assert from 'node:assert/strict';
import test from 'node:test';

import type { ReaderArticle, ReaderBlock } from '../src/types/browser';
import { readerArticleToMarkdown, readerBlocksToMarkdown } from '../src/utils/markdown';

test('readerBlocksToMarkdown renders every block type', () => {
  const blocks: ReaderBlock[] = [
    { type: 'heading', level: 2, text: 'Section' },
    { type: 'paragraph', text: 'Hello world.' },
    { type: 'blockquote', text: 'Quoted line one\nline two' },
    { type: 'list', ordered: false, items: ['one', 'two'] },
    { type: 'list', ordered: true, items: ['first'] },
    { type: 'code', text: 'const x = 1;' },
    { type: 'image', src: 'https://example.com/i.png', alt: 'A picture' },
  ];

  const md = readerBlocksToMarkdown(blocks);

  assert.match(md, /^## Section$/m);
  assert.match(md, /^Hello world\.$/m);
  assert.match(md, /^> Quoted line one\n> line two$/m);
  assert.match(md, /^- one\n- two$/m);
  assert.match(md, /^1\. first$/m);
  assert.match(md, /^```\nconst x = 1;\n```$/m);
  assert.match(md, /!\[A picture\]\(https:\/\/example\.com\/i\.png\)/);
});

test('code fences grow past backticks inside the code', () => {
  const md = readerBlocksToMarkdown([{ type: 'code', text: '```\nnested\n```' }]);
  assert.equal(md, '````\n```\nnested\n```\n````');
});

test('multiline list items are indented under their marker', () => {
  const md = readerBlocksToMarkdown([
    { type: 'list', ordered: true, items: ['first line\nsecond line', 'next'] },
  ]);
  assert.equal(md, '1. first line\n   second line\n2. next');
});

test('readerArticleToMarkdown renders the header and body', () => {
  const article: ReaderArticle = {
    title: 'Test Article',
    byline: 'Jane Doe',
    siteName: 'Example News',
    excerpt: 'A short excerpt.',
    readingTimeMinutes: 3,
    wordCount: 500,
    isReadable: true,
    blocks: [{ type: 'paragraph', text: 'Body text.' }],
  };

  const md = readerArticleToMarkdown(article, 'https://example.com/a');

  assert.match(md, /^# Test Article\n/);
  assert.match(md, /\*Jane Doe · Example News · 3 min read\*/);
  assert.match(md, /A short excerpt\./);
  assert.match(md, /<https:\/\/example\.com\/a>/);
  assert.match(md, /Body text\.\n$/);
});

test('readerArticleToMarkdown omits missing metadata', () => {
  const article: ReaderArticle = {
    title: 'Bare',
    siteName: '',
    readingTimeMinutes: 0,
    wordCount: 0,
    isReadable: true,
    blocks: [],
  };

  assert.equal(readerArticleToMarkdown(article), '# Bare\n');
});
