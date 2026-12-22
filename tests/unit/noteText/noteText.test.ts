import { describe, expect, it, vi } from 'vitest';
import { noteTextForPlayers, withoutComments } from '../../../src/app/services/noteText/noteText';
import { playerText } from '../../../src/app/services/noteText/playerText';
import { SECRET, SECRET_NOTES, WRITTEN_ANEW } from './secretNotes.ts';

const closed = { note: () => null, image: () => false };
/** A note as a player reads it where no link of it opens anything. */
const read = (content: string, from = 0): string => playerText(noteTextForPlayers(content, from, from, content.length) ?? '', closed, 64).text;
const bodyStart = (content: string): number => (content.startsWith('---\n') ? content.indexOf('\n---\n') + 5 : 0);

describe('what of a note players read', () => {
  describe.each(Object.entries(WRITTEN_ANEW))('%s', (_, anew) => {
    it.each(SECRET_NOTES.map((each) => [each.name, each] as const))('keeps the GM\'s from them: %s', (_name, { text, shown }) => {
      const written = anew(text);
      const seen = read(written, anew(text.slice(0, bodyStart(text))).length);
      expect(seen).not.toContain(SECRET);
      for (const words of shown) expect(seen).toContain(anew(words).replaceAll('\r', '').trim());
    });
  });

  it('leaves a text without anything of the GM\'s as it is written', () => {
    const text = '# Lore\n\nA *bright* streak, `2d6` and **8d6** fire.\n\n- one\n  - two\n\n> [!note] Rest\n> Eight hours.\n\n```\nplain `code`\n```\n\n```ad-quote\nRead aloud.\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n- [ ] ready\n\n5 < 6 and [web](https://a.b/c) and [brackets] and a_b';
    expect(read(text)).toBe(text);
  });

  it('finds a comment that opens before the part and closes in it, and reads no part under a heading that is itself hidden', () => {
    const content = '# One\n%% SECRET\n# Two\nSECRET %%\nshown\n';
    const two = content.indexOf('# Two');
    expect(noteTextForPlayers(content, 0, two + 5, content.length)).toBeNull();
    const open = '# One\n# Two\nfair %%\n# Three\nSECRET %% shown';
    expect(noteTextForPlayers(open, 0, open.indexOf('fair') - 1, open.indexOf('# Three'))).toBe('fair');
    const windows = '---\r\na: b\r\n---\r\nfirst\r\n# Two\r\nfair\r\n# Three\r\nlast';
    expect(noteTextForPlayers(windows, windows.indexOf('first'), windows.indexOf('\r\nfair'), windows.indexOf('# Three'))).toBe('fair');
  });

  it('leaves out a line that still says a sentence the GM hid', () => {
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(noteTextForPlayers('Fair.\nThe baron is the heir to it all.\n%%\nThe baron is the heir to it all\n%%\nwords.', 0, 0, 200)).toBe('Fair.\n\nwords.');
    told.mockRestore();
  });

  it('takes only comments out of a text that is no note', () => {
    expect(withoutComments('Heavy. %%SECRET%%\n```statblock\nhp: 9 %%SECRET%%\n```')).toBe('Heavy. \n```statblock\nhp: 9 \n```');
  });

  it('reads a long note of lone marks, brackets or backticks without holding Obsidian up', () => {
    const started = performance.now();
    for (const part of ['<!-- x\n', 'a ` b\n', '[[[(((', '%% ', '- `` a\n', '```\n<!-- x\n', '[a](', '[[a|', '<a b="', '[a]: "b\n', '<b>x</b>', '](', '[[a/b]] ']) read(part.repeat(100_000 / part.length));
    // Read once over they take a tenth of a second together; read anew from every mark, minutes
    expect(performance.now() - started).toBeLessThan(5000);
  });

  const randomFrom = (start: number): (() => number) => {
    let seed = start;
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  };

  // Marks put together in any order, most of them torn: what is written out is still never what a link or a tag names
  it('names no place in 10,000 notes of torn marks', () => {
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const parts = [
      '[[GM/SECRET/Orlok|baron]]', '[[GM/SECRET/Orlok]]', '[him](GM/SECRET/x.md)', '[him](<GM/SECRET a/x.md> "SECRET")', '![[GM/SECRET/p.png|300]]', '![SECRET](GM/SECRET/p.png)', '![SECRET](https://a.b/c.png)',
      '<a href="GM/SECRET/a.md" title="SECRET heir">', '</a>', '<b>', '</b>', '<img alt="SECRET">', '<style>SECRET</style>', '<span hidden>SECRET <b>x</b> SECRET</span>', '<div>', '</div>',
      '\n\n[1]: GM/SECRET/i.md "SECRET"\n', '\n\n[1]: SECRET.md\n"SECRET\nSECRET"\n\n', '[x][1]', '`', '``', '`x`', '**', '[', ']', '(', ')', '|', '\n', '\n\n', '\n> ', '\n- ', '\n1. ', 'word ', '\\', '!', '<', '>', '"', "'", ' ', '[[',
      '\n\n%%\nSECRET\n\nSECRET\n%%\n\n', '\n\n<!--\nSECRET\n\nSECRET\n--> ', '%%SECRET%%', '\n```\n', '\n\n```statblock\nSECRET\n```\n', '\n\n> ```dataview\n> SECRET\n> ```\n\n', '\n\n| a | b |\n| - | - |\n| [[GM/SECRET\\|b]] | c |\n\n',
    ];
    const random = randomFrom(20261223);
    const uncovered: string[] = [];
    for (let made = 0; made < 10_000; made += 1) {
      const text = Array.from({ length: 2 + Math.floor(random() * 9) }, () => parts[Math.floor(random() * parts.length)] ?? '').join('');
      if (read(text).includes(SECRET)) uncovered.push(text);
    }
    expect(uncovered.slice(0, 3)).toEqual([]);
    told.mockRestore();
  });

  // Whole blocks as a GM writes them, one after the other in any order: none may uncover another's secret
  it.each(Object.entries(WRITTEN_ANEW))('keeps every secret in 2,000 notes put together from such blocks, %s', (_, anew) => {
    const parts = [
      'Fair words.', 'It costs 50%% of it.', 'Fair %%SECRET%% words.', '%%\nSECRET\n\nSECRET\n%%', '%% SECRET %%', '<!-- SECRET -->', '<!--\nSECRET\n\nSECRET\n-->', 'Use `%%` here.', 'Use `<!--` here.',
      '```statblock\nSECRET\n```', '```\ncode %%\n```', '> [!info] T\n> ```dataview\n> SECRET\n> ```', '> %%SECRET%% said', '- one %%SECRET%%\n- two', '- ```statblock\n  SECRET\n  ```', '# Head %%SECRET%%', 'a ` alone', '`` ` ``', '| a | b |\n| --- | --- |\n| %%SECRET%% | x |', '1. one\n\n   %%\n   SECRET\n   %%', '[x](SECRET/y.md)', '<div>%%SECRET%%</div>',
      '%%\na\n%% ```statblock\nSECRET\n```', '<!--\na\n--> ```statblock\nSECRET\n```', '[1]: SECRET/x.md\n"a\nSECRET"', '<a href="SECRET/a`b.md">x</a>', '[[GM/SECRET`x/y|z]]', '[[SECRET/a|the [[b|c]]]]', '<span hidden>SECRET</span>', '- [x](<SECRET/a b.md>)',
    ];
    const random = randomFrom(20261222);
    const uncovered: string[] = [];
    for (let made = 0; made < 2000; made += 1) {
      const text = Array.from({ length: 2 + Math.floor(random() * 6) }, () => parts[Math.floor(random() * parts.length)] ?? '').join('\n\n');
      if (read(anew(text)).includes(SECRET)) uncovered.push(text);
    }
    expect(uncovered.slice(0, 3)).toEqual([]);
  });
});
