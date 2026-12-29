import { describe, expect, it, vi } from 'vitest';
import { noteTextForPlayers, withoutComments } from '../../../src/app/services/noteText/noteText';
import { playerText } from '../../../src/app/services/noteText/playerText';
import { SECRET, WRITTEN_ANEW } from '../../helpers/commentNotes.ts';
import { SECRET_NOTES } from './secretNotes.ts';
import { randomFrom, tornNote } from './tornNotes.ts';

const closed = { note: () => null, image: () => false };
/** A note as a player reads it where no link of it opens anything. */
const read = (content: string, from = 0): string => playerText(noteTextForPlayers(content, from, from, content.length, 'Note') ?? '', closed, 64).text;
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
    expect(noteTextForPlayers(content, 0, two + 5, content.length, 'Note')).toBeNull();
    const open = '# One\n# Two\nfair %%\n# Three\nSECRET %% shown';
    expect(noteTextForPlayers(open, 0, open.indexOf('fair') - 1, open.indexOf('# Three'), 'Note')).toBe('fair');
    const windows = '---\r\na: b\r\n---\r\nfirst\r\n# Two\r\nfair\r\n# Three\r\nlast';
    expect(noteTextForPlayers(windows, windows.indexOf('first'), windows.indexOf('\r\nfair'), windows.indexOf('# Three'), 'Note')).toBe('fair');
  });

  it('leaves out a line that still says a sentence the GM hid', () => {
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(noteTextForPlayers('Fair.\nThe baron is the heir to it all.\n%%The baron is the heir to it all%%\nwords.', 0, 0, 200, 'Note')).toBe('Fair.\n\nwords.');
    told.mockRestore();
  });

  it('sends no player the picture of a printed page, and leaves the other pictures of the note where they stand', () => {
    const content = '![[Bestiary/print/Marsh Hound.webp|atlas-print]]\n\nIt hunts at dusk.\n\n![[Hound.png|300]]';
    expect(noteTextForPlayers(content, 0, 0, content.length, 'Note')).toBe('It hunts at dusk.\n\n![[Hound.png|300]]');
    expect(noteTextForPlayers('![[Bestiary/print/Marsh Hound.webp|atlas-print]]', 0, 0, 48, 'Note') ?? '').toBe('');
  });

  it('leaves blocks in a text that is no note, and takes comments and what HTML hides out of it', () => {
    expect(withoutComments('Heavy.\n\n```statblock\nhp: 9\n```\n\nOld.<b hidden>SECRET</b>', 'Bow')).toBe('Heavy.\n\n```statblock\nhp: 9\n```\n\nOld.');
    expect(withoutComments('Heavy. %%SECRET%%\n\nOld.', 'Bow')).toBe('Heavy. \n\nOld.');
  });

  it('ends a note where it is in doubt what is hidden, a part that comes after it holds nothing, and tells the console once where, without its words', () => {
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const content = '# One\nfair\n# Two\nIt costs 50%% SECRET\n# Three\nSECRET';
    const [two, three] = [content.indexOf('# Two'), content.indexOf('# Three')];
    expect(noteTextForPlayers(content, 0, 5, two, 'Doubt')).toBe('fair');
    expect(noteTextForPlayers(content, 0, two + 5, three, 'Doubt')).toBe('It costs 50');
    expect(noteTextForPlayers(content, 0, three + 7, content.length, 'Doubt')).toBeNull();
    expect(told.mock.calls).toEqual([[expect.stringMatching(/"Doubt" only up to line 4: .*%% or <!--/)]]);
    expect(told.mock.calls.flat().join()).not.toContain('SECRET');
    told.mockRestore();
  });

  it('takes a mark right before a word for the beginning of a comment, though one before it is open', () => {
    expect(read('Fair\n\none %% two %%SECRET\nSECRET%% three %% four')).toBe('Fair\n\none');
  });

  it('tells nothing of a link the text ends in', () => {
    expect(read('Fair [[GM/Orlok %%SECRET%%|baron]]')).toBe('Fair');
    expect(read('Fair [baron](GM/Orlok%%.md)')).toBe('Fair [baron');
    expect(read('Fair [[GM/Orlok <style>SECRET')).toBe('Fair');
  });

  it('leaves a line that also stands in a block a plugin reads', () => {
    expect(read('image: "[[goblin.webp]]" in its header\n\n```yaml\nimage: "[[goblin.webp]]" in its header\n```\n\nwords.')).toBe('image: "goblin" in its header\n\n\n\nwords.');
  });

  it('reads a long note of lone marks, brackets or backticks without holding Obsidian up', () => {
    const started = performance.now();
    for (const part of ['<!-- x\n', 'a ` b\n', '[[[(((', '%% ', '- `` a\n', '```\n<!-- x\n', '[a](', '[[a|', '<a b="', '[a]: "b\n', '<b>x</b>', '<b x', '<b hidden>x</b>', '```x\n<style>\n```\n', '%% a %% ', '<!-- a --> ', '$', '[^1]: a\n', '](', '[[a/b]] ']) read(part.repeat(100_000 / part.length));
    // Read once over they take a tenth of a second together; read anew from every mark, minutes
    expect(performance.now() - started).toBeLessThan(5000);
  });

  // To judge a change to what is hidden, make millions of them: a second makes some fifty thousand
  it('uncovers nothing of the GM\'s in 20,000 notes of whole and torn marks', () => {
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const random = randomFrom(20261225);
    const notes = Array.from({ length: 20_000 }, () => tornNote(random));
    const seen = notes.map((text) => noteTextForPlayers(text, 0, 0, text.length, 'Torn') ?? '');
    expect(notes.filter((_, index) => seen[index]?.includes(SECRET)).slice(0, 3)).toEqual([]);
    // Most of them still say something
    expect(seen.filter((text) => text !== '').length).toBeGreaterThan(15_000);
    told.mockRestore();
  });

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
