import type { ReaderArticle, ReaderBlock } from '../types/browser';

/** Longest run of backticks in `text`, so a code fence can never be closed early. */
function longestBacktickRun(text: string): number {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) {
    if (run.length > longest) longest = run.length;
  }
  return longest;
}

function codeBlockToMarkdown(text: string): string {
  const fence = '`'.repeat(Math.max(3, longestBacktickRun(text) + 1));
  return `${fence}\n${text.replace(/\n$/, '')}\n${fence}`;
}

function listToMarkdown(ordered: boolean, items: string[]): string {
  return items
    .map((item, index) => {
      const marker = ordered ? `${index + 1}.` : '-';
      const [first, ...rest] = item.split('\n');
      const indent = ' '.repeat(marker.length + 1);
      return [`${marker} ${first}`, ...rest.map((line) => `${indent}${line}`)].join('\n');
    })
    .join('\n');
}

/** Serialize the reader article's blocks to Markdown. */
export function readerBlocksToMarkdown(blocks: ReaderBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return `${'#'.repeat(block.level)} ${block.text}`;
        case 'paragraph':
          return block.text;
        case 'blockquote':
          return block.text
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n');
        case 'list':
          return listToMarkdown(block.ordered, block.items);
        case 'code':
          return codeBlockToMarkdown(block.text);
        case 'image':
          return `![${block.alt || ''}](${block.src})`;
      }
    })
    .join('\n\n');
}

/** Serialize a full reader article (title, metadata, source, body) to Markdown. */
export function readerArticleToMarkdown(article: ReaderArticle, sourceUrl?: string): string {
  const lines: string[] = [`# ${article.title}`];

  const meta: string[] = [];
  if (article.byline) meta.push(article.byline);
  if (article.siteName) meta.push(article.siteName);
  if (article.readingTimeMinutes > 0) meta.push(`${article.readingTimeMinutes} min read`);
  if (meta.length > 0) lines.push('', `*${meta.join(' · ')}*`);

  if (article.excerpt) lines.push('', article.excerpt);

  if (sourceUrl) lines.push('', `<${sourceUrl}>`);

  const body = readerBlocksToMarkdown(article.blocks);
  if (body) lines.push('', body);

  return `${lines.join('\n')}\n`;
}
