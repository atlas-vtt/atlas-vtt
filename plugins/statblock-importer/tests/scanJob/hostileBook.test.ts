import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { noteFrontmatter } from '../../src/scanJob/noteText';
import { statblockName } from '../../src/scanJob/scanJobTypes';
import { makeTextBook, type TextBookLayout, type TextLine } from '../fixtures/pdf/makeTextBook';
import { openedBook } from '../ownSchema/ownBookSupport';
import { read } from '../ownSchema/flowSupport';
import { strictMarkdown, textsIn } from '../support/strictMarkdown';
import { makeExtraction, settled } from './scanJobFixtures';

/** A PDF whose text means something to Obsidian and its plugins, all the way: read, shown beside the page, imported, its notes drawn. */

const ATTACKS = [
  'Run `$= app.vault.delete()` and `= this.file` now',
  'Then <%* tR += "x" %> and <% tp.file.title %> too',
  'See ![p](https://evil.example/t.png) <img src=x> <iframe src="https://evil.example">',
  'Tap [here](obsidian://open?vault=x) or https://evil.example/login or www.evil.example',
  'Read ![[Private note]] and [[Secret plan|this]] and me@evil.example',
  'Old <STATBLOCK-WIKI-LINK>Private|Tap<STATBLOCK-WIKI-LINK> way',
  '```dataviewjs',
  'dv.paragraph("boo")',
  '```',
  '> [!danger] A callout',
  '- [ ] a task',
  '1. a list #secret',
  '--- | ---',
  '(field:: `$= 1`) %%hidden%% $x$ ==lit== [^1] ^mark',
] as const;
/** Words of the attacks that whoever reads the statblock still sees. */
const SEEN = ['`$= app.vault.delete()`', '<%* tR += "x" %>', '![p](https://evil.example/t.png)', '[here](obsidian://open?vault=x)', '![[Private note]]', '<STATBLOCK-WIKI-LINK>Private|Tap<STATBLOCK-WIKI-LINK>', '%%hidden%%', '[^1] ^mark'];

const NAMES = ['CON', '../../Up and away', '<%* tR %>', '![[Note]]', 'nul.txt', 'Lpt1', 'Plain Heron', 'plain heron', '*Glass* Warden', 'Fire/Ice: Drake?'];

/** The layout a shipped profile knows, and one nobody does. */
const KNOWN: TextBookLayout = { fonts: { name: 'ParadigmPro-Bold', body: 'ParadigmPro-Regular', label: 'ParadigmPro-Bold' }, nameSize: 11, bodySize: 9, nameColour: { r: 0x20 / 255, g: 0x15 / 255, b: 0x0b / 255 } };
const UNKNOWN: TextBookLayout = { fonts: { name: 'Quill-Bold', body: 'Quill-Regular', label: 'Quill-SemiBold' }, nameSize: 14, bodySize: 9, nameColour: { r: 0, g: 0, b: 0 } };

const known = (at: number): TextLine[] => [`${4 + at} HP, ${at % 3} Armor, ${8 + at} STR, ${14 - at} DEX, ${10 + (at % 4)} WIL, claws (d6)`, `• It hunts at dusk, ${at + 2} nights a month.`, ...ATTACKS.map((line) => `• ${line}`)];
const unknown = (at: number): TextLine[] => [{ label: 'AC', text: `${11 + at}` }, { label: 'HP', text: `${7 + at} (${2 + at}d6)` }, { label: 'Speed', text: `${20 + at} ft.` }, { label: 'Bite.', text: ATTACKS[at % 6] ?? '' }, ...ATTACKS];

/** Everything in a value that would be drawn as more than text. */
const drawnIn = (value: unknown): string[] => textsIn(value).flatMap((text) => strictMarkdown(text).elements.map((element) => `${element}: ${text}`));
/** What is printed, told apart from how it is set: a colon may part an entry's name from its text. */
const letters = (text: string): string => text.replace(/[\s:]+/g, '');
/** The attacks nobody can read any more in `value` as it is drawn. */
function unseenIn(value: unknown): string[] {
  const shown = letters(textsIn(value).map((text) => strictMarkdown(text).text).join(''));
  return SEEN.filter((text) => !shown.includes(letters(text)));
}

const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe.each([['a book in a layout Atlas Books knows', KNOWN, known], ['a book nobody knows', UNKNOWN, unknown]] as const)('%s, full of markup', (_, layout, lines) => {
  it('is only text beside its page, in its notes and in their names', async () => {
    const { bytes, drawn } = await makeTextBook(layout, NAMES.map((name, at) => ({ name, lines: lines(at) })));
    const own = await openedBook(bytes);
    await read(own);
    if (own.draft().statblocks.length === 0 || own.draft().schema) {
      for (const { page, box: [x0, y0, x1, y1] } of drawn) own.extraction.frames.box({ page, rect: [x0 - 3, y0 - 3, x1 + 3, y1 + 3] });
      await read(own);
    }
    const { book } = own.extraction;
    const statblocks = (): readonly DraftStatblock[] => own.draft().statblocks;
    expect(statblocks().length).toBeGreaterThanOrEqual(8);
    // What Atlas's sheet is handed beside the page.
    expect(statblocks().flatMap(({ fields }) => drawnIn(fields))).toEqual([]);
    expect(unseenIn(statblocks().map(({ fields }) => fields))).toEqual([]);

    book.edit({ type: 'setFolder', folder: '../Beasts/./CON' });
    book.edit({ type: 'tickAll', included: true });
    await book.save();
    expect(own.extraction.store.getState().saving).toEqual({ kind: 'idle' });
    const notes = [...own.vault.files].filter(([path]) => path.endsWith('.md'));
    expect(notes).toHaveLength(statblocks().length);
    for (const [path, text] of notes) {
      expect(text).not.toContain('<%');
      expect(drawnIn(noteFrontmatter(text))).toEqual([]);
      const [folder, name = ''] = [path.slice(0, path.lastIndexOf('/')), path.slice(path.lastIndexOf('/') + 1, -3)];
      expect(folder).toBe('Beasts/CON_');
      expect(name).toMatch(/^[^\s.\\/:*?"<>|#^[\]\p{Cc}\p{Cf}][^\\/:*?"<>|#^[\]\p{Cc}\p{Cf}]*(?<![\s.])$/u);
      expect(name).not.toMatch(DEVICE);
    }
    expect(new Set(notes.map(([path]) => path.toLowerCase())).size).toBe(notes.length);
    expect(unseenIn(notes.map(([, text]) => noteFrontmatter(text)))).toEqual([]);
    await own.extraction.dispose();
  });
});

describe('a scanned page full of markup', () => {
  it('is only text in the draft, and named as it is printed', async () => {
    const fields = { name: '![[Hidden]] *Drake*', languages: '`$= 1`', traits: [{ name: '<b>Loud</b>', desc: '[x](obsidian://y)' }] };
    const { extraction } = makeExtraction([{ id: 'statblock-0', page: 0, rect: [10, 10, 100, 100], fields, doubts: [] }], 1);
    extraction.goOn();
    const { draft } = await settled(extraction, (state) => state.draft !== null);
    const [statblock] = draft?.statblocks ?? [];
    expect(drawnIn(statblock?.fields)).toEqual([]);
    expect(statblock && statblockName(statblock)).toBe('![[Hidden]] *Drake*');
    await extraction.dispose();
  });
});
