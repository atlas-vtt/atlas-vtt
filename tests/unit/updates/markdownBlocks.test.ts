import { describe, expect, it } from 'vitest';
import { parseBlocks } from '../../../src/app/updates/notes/markdownBlocks';
import { parseInline, safeHref } from '../../../src/app/updates/notes/markdownInline';
import bundle from '../../../src/app/changelog/recentReleases.json';

const text = (value: string) => ({ kind: 'text', text: value });

describe('release notes Markdown', () => {
  it('reads headings, paragraphs and nested bullets with a paragraph of their own', () => {
    const markdown = '## New\n\n**Atlas Online**\n- **Founder Edition:** Lifetime.\n- Discount\n\n  Closed beta accounts get it.\n  - Nested `code`\n\n## Fixed\n\n1. First\n2. Second';
    expect(parseBlocks(markdown)).toEqual([
      { kind: 'heading', children: [text('New')] },
      { kind: 'paragraph', children: [{ kind: 'strong', children: [text('Atlas Online')] }] },
      { kind: 'list', items: [
        [{ kind: 'paragraph', children: [{ kind: 'strong', children: [text('Founder Edition:')] }, text(' Lifetime.')] }],
        [
          { kind: 'paragraph', children: [text('Discount')] },
          { kind: 'paragraph', children: [text('Closed beta accounts get it.')] },
          { kind: 'list', items: [[{ kind: 'paragraph', children: [text('Nested '), { kind: 'code', text: 'code' }] }]] },
        ],
      ] },
      { kind: 'heading', children: [text('Fixed')] },
      { kind: 'list', items: [[{ kind: 'paragraph', children: [text('First')] }], [{ kind: 'paragraph', children: [text('Second')] }]] },
    ]);
  });

  it('opens links to https only and shows every other link, picture and HTML as text', () => {
    expect(parseInline('[site](https://atlas-vtt.dev/pricing) and [x](javascript:alert(1)) and [y](http://plain.example) ![cat](https://e.com/cat.png) <img src=x onerror=alert(1)> <b>bold</b>')).toEqual([
      { kind: 'link', href: 'https://atlas-vtt.dev/pricing', children: [text('site')] },
      text(' and x) and y cat <img src=x onerror=alert(1)> <b>bold</b>'),
    ]);
    expect(parseInline('Help: https://www.patreon.com/cw/atlas_vtt.')).toEqual([
      text('Help: '), { kind: 'link', href: 'https://www.patreon.com/cw/atlas_vtt', children: [text('https://www.patreon.com/cw/atlas_vtt')] }, text('.'),
    ]);
    expect(safeHref(' HTTPS://Example.com/a ')).toBe('https://example.com/a');
    expect(safeHref('data:text/html,<script>')).toBeNull();
    expect(safeHref('//example.com')).toBeNull();
  });

  it('keeps emphasis marks inside words and unclosed marks as text', () => {
    expect(parseInline('snake_case_name, 2 * 3 * 4, **open, *it*, __bold__, \\*not\\*')).toEqual([
      text('snake_case_name, 2 * 3 * 4, **open, '), { kind: 'em', children: [text('it')] }, text(', '),
      { kind: 'strong', children: [text('bold')] }, text(', *not*'),
    ]);
  });

  it('shows a fenced block as code and drops rules', () => {
    expect(parseBlocks('```js\nalert(1)\n```\n\n---\n> quoted')).toEqual([
      { kind: 'code', text: 'alert(1)' },
      { kind: 'paragraph', children: [text('quoted')] },
    ]);
  });

  it('reads every note Atlas bundles without losing a word of text', () => {
    const words = (value: unknown): string => JSON.stringify(value).replace(/[^A-Za-z]+/g, ' ');
    for (const release of bundle.releases) {
      const blocks = parseBlocks(release.markdown);
      expect(blocks.length).toBeGreaterThan(0);
      const plain = release.markdown.replace(/\]\(https:[^)]*\)/g, ']').replace(/[^A-Za-z]+/g, ' ').trim();
      for (const word of plain.split(' ').slice(0, 200)) expect(words(blocks)).toContain(word);
    }
  });

  it('keeps the marks of code that look like a quote, and drops those of a quoted block of code', () => {
    expect(parseBlocks('```\n> run\n>>> 1 + 1\n```\n> after')).toEqual([{ kind: 'code', text: '> run\n>>> 1 + 1' }, { kind: 'paragraph', children: [text('after')] }]);
    expect(parseBlocks('> ```\n> run\n> ```')).toEqual([{ kind: 'code', text: 'run' }]);
  });

  it('reads a quoted list as a list, and an empty bullet as an empty item', () => {
    expect(parseBlocks('> - One\n> - Two\n\n> > 1. Three')).toEqual([
      { kind: 'list', items: [[{ kind: 'paragraph', children: [text('One')] }], [{ kind: 'paragraph', children: [text('Two')] }], [{ kind: 'paragraph', children: [text('Three')] }]] },
    ]);
    expect(parseBlocks('- \n- a')).toEqual([{ kind: 'list', items: [[], [{ kind: 'paragraph', children: [text('a')] }]] }]);
  });

  it('never throws and never loses a word, whatever marks stand where', () => {
    const pieces = ['> ', '- ', '1. ', '  ', '\n', '\n\n', '# ', '```', '**', '_', '`', '[', '](https://e.com)', '](', '![', '---', '\\', '\t', 'word', ' ', '<b>', 'https://e.com'];
    let seed = 7;
    const next = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648);
    for (let run = 0; run < 3000; run += 1) {
      const markdown = Array.from({ length: 24 }, () => pieces[next() % pieces.length]).join('');
      const read = JSON.stringify(parseBlocks(markdown));
      // Words may only go with what is not shown: a code block's first line, a link's address.
      if (!/```|\]\(/.test(markdown)) expect(read.split('word').length, markdown).toBe(markdown.split('word').length);
    }
  });

  it('stays shallow on deeply nested input', () => {
    const deep = `${'['.repeat(5000)}x${'](https://e.com)'.repeat(5000)}`;
    const nested = Array.from({ length: 500 }, (_, i) => `${' '.repeat(i * 2)}- level ${i}`).join('\n');
    for (const input of [deep, nested, '> '.repeat(10_000)]) expect(() => parseBlocks(input)).not.toThrow();
  });
});
