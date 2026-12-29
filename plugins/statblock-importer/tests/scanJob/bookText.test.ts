import { describe, expect, it } from 'vitest';
import { asMarkdown, asPrinted, fieldsAsMarkdown, valueAsMarkdown, valueAsPrinted, writerOf } from '../../src/scanJob/bookText';
import { seeded } from '../support/seeded';
import { strictMarkdown } from '../support/strictMarkdown';

/** Pieces of every kind of markup, of line starts, of print and of what cannot be seen. */
const PIECES = [
  '`', '```', '*', '**', '_', '__', '[', ']', '[[', ']]', '![[', '](', ')', '(', '<', '>', '<%', '%>', '%%', '%', '$', '$$', '$=', '=', '==', '===', '~', '~~', '~~~', '#', '##', '^', '^[', '[^1]: ',
  '&', '&lt;', '&#60;', '&copy', ':', '::', '//', 'https://', 'http://x.example', 'obsidian://open', 'www.', '@', '@hp', 'me@x.example', '|', '| --- |', '---', '- - -', '-', '- ', '+ ', '* ', '1. ', '1) ', '#1', '#12-',
  '> ', '[!note]', '- [ ] ', '\\', '\\\\', '\n', '\n\n', '\r', '\r\n', '\t', '    ', '  ', ' ', ' ', ' ', '\u00a0', '\u2003', '\u2028', '\u202e', '\u200b', '\u2060', '\u0000', '<b>', '</b>', '<!--', '-->', '<img src=x>', '<iframe src=x>',
  '<STATBLOCK-WIKI-LINK>', '{{', '}}', 'dataviewjs', 'word', 'Hit', '\u00e9', '\u0436', '\u7adc', '\u{1f600}', '.', ',', ';', '!', '?', '"', "'", '/', 'x:: y', '12', '+5',
];
const RUNS = 20_000;

/** The words as someone sees them: what cannot be seen is out, and every blank is one. */
const seen = (text: string): string => text.replace(/[\u0000\u200b\u2060\u202e]/g, '').replace(/\s+/g, ' ').trim();

function randomTexts(): string[] {
  const below = seeded(20261229);
  return Array.from({ length: RUNS }, () => Array.from({ length: 1 + below(14) }, () => PIECES[below(PIECES.length)] ?? '').join(''));
}

describe('text of a book as Markdown', () => {
  it('reads as it is printed, whatever it holds, and draws nothing else', () => {
    const wrong = randomTexts().flatMap((text) => {
      const { elements, text: drawn } = strictMarkdown(asMarkdown(text));
      return elements.length > 0 || seen(drawn) !== seen(text) ? [{ text, markdown: asMarkdown(text), elements }] : [];
    });
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('draws the items of a list a reader made as items, and nothing else in them', () => {
    const wrong = randomTexts().filter((text) => {
      const [first = '', ...rest] = asMarkdown(text, true).split('\n');
      return strictMarkdown([first, ...rest.map((line) => (line.startsWith('- ') ? line.slice(2) : line))].join('\n')).elements.length > 0;
    });
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('comes back as it was printed, and is written the same again', () => {
    const wrong = randomTexts().filter((text) => {
      const markdown = asMarkdown(text);
      return seen(asPrinted(markdown)) !== seen(text) || asMarkdown(asPrinted(markdown)) !== markdown;
    });
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('is left as it is where print means nothing by its marks', () => {
    for (const text of [
      '+5 to hit, reach 5 ft., 2d6 + 3 slashing damage (half on a save).', '50 % of the time; see Table #1, #12.', 'Bed & Board, R&R', '\u201cAwww...\u201d - Passive', 'HP > 10 or AC = 12', '10 (4d4)', '-', '\u2013', '1.', '30 ft. | 60 ft.', '~20 hours', '7:30', 'and/or', 'it\u2019s \u201cdone\u201d!', '1\u20443 {x}', 'Claws\u2003+4\u20031d6',
      'First line\nsecond line, d20 + 5\n+5 to hit\n-2 to all\n1d6 each',
    ]) expect(asMarkdown(text)).toBe(text);
  });

  it.each([
    ['inline script', '`$= app.vault.delete()`', 'code'],
    ['a query', '`= this.file`', 'code'],
    ['a code block', '```dataviewjs\nrun()\n```', 'code'],
    ['a template run on a new note', '<%* tR += "x" %>', 'template'],
    ['an embed', '![[Private note]]', 'link'],
    ['a link to an app', '[tap](obsidian://open?vault=x)', 'link'],
    ['a link as a bestiary writes it', '<STATBLOCK-WIKI-LINK>Private|Tap<STATBLOCK-WIKI-LINK>', 'link'],
    ['an outside picture', '![p](https://x.example/t.png)', 'link'],
    ['html', '<iframe src="https://x.example"></iframe>', 'html'],
    ['a bare address', 'https://x.example/t.png', 'address'],
    ['a mail address', 'me@x.example', 'address'],
    ['a tag', 'see #secret', 'tag'],
    ['a field whose value is Markdown again', '(a:: b)', 'field'],
    ['a field before an address', '(a::://b.example)', 'field'],
    ['a value of the statblock', 'Ask @str', 'reference'],
    ['math', '$x$', 'math'],
    ['a comment', '%%hidden%%', 'comment'],
    ['a callout', '> [!danger] Boo\n> more', 'quote'],
    ['a task', 'Now:\n- [ ] do', 'list'],
    ['a table', 'a | b\n--- | ---\n1 | 2', 'table'],
    ['a heading by the line under it', 'text\n---', 'rule'],
    ['an indented line', 'a\n\n    code', 'code'],
    ['the mark of a block', 'text ^mark', 'note'],
    ['a footnote', 'x[^1]', 'bracket'],
  ])('makes plain text of %s', (_, text, kind) => {
    expect(strictMarkdown(text).elements).toContain(kind);
    expect(strictMarkdown(asMarkdown(text)).elements).toEqual([]);
    expect(seen(strictMarkdown(asMarkdown(text)).text)).toBe(seen(text));
  });

  it('keeps the lists a reader makes of printed ones, whose items are only text', () => {
    const list = 'Choose one:\n- 1. *run*\n- [ ] - hide\n-  # wait\n\n- 5 more';
    expect(asMarkdown(list, true)).toBe('Choose one:\n- 1\\. \\*run\\*\n- \\[ \\] - hide\n- \\# wait\n\n- 5 more');
    expect(asMarkdown(list)).toBe('Choose one:\n\\- 1. \\*run\\*\n\\- \\[ \\] - hide\n\\-  \\# wait\n\n\\- 5 more');
  });

  it('is written into every text of a value, at any depth, and into no key a template names', () => {
    const read = { ac: 14, stats: [10, null], actions: [{ name: 'Bite [x]', desc: '*snap*', damage_type: 'a_b' }], saves: [{ '`con`': 5 }], open: true };
    const held = fieldsAsMarkdown(read, false);
    expect(held).toEqual({ ac: 14, stats: [10, null], actions: [{ name: 'Bite \\[x\\]', desc: '\\*snap\\*', damage_type: 'a\\_b' }], saves: [{ '\\`con\\`': 5 }], open: true });
    expect(valueAsPrinted(held.actions ?? null)).toEqual(read.actions);
  });

  it('tells Markdown of the user\u2019s own from printed text', () => {
    const own = ['**mine**', [{ name: 'A', desc: '[[Note]]' }]];
    const printed = [valueAsMarkdown('**print**'), 'plain', null, valueAsMarkdown('One:\n- two'), valueAsMarkdown('One:\n- two', true)];
    expect([own.map((value) => writerOf(value) === null), printed.map((value) => writerOf(value)?.(valueAsPrinted(value)))]).toEqual([[true, true], printed]);
    expect(asPrinted('**mine**')).toBe('**mine**');
  });
});
