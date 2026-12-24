import { describe, expect, it } from 'vitest';
import { indexEntries } from '../../src/read/outlineIndexes';
import type { OutlineEntry } from '../../src/source/pdfTypes';

const entry = (title: string, page: number | null, children: readonly OutlineEntry[] = []): OutlineEntry => ({ title, page, top: null, children });
const titles = (outline: readonly OutlineEntry[]): string[] => [...indexEntries(outline)].map((each) => each.title);

/** Three chapters with their sections, a back cover, then the lairs again "by danger". */
const CHAPTERS = [
  entry('Cover', 0),
  entry('The Wilds', 3, [entry('Marsh', 3), entry('Fen', 4)]),
  entry('The Caves', 8, [entry('Upper Caves', 9), entry('Deeps', 12)]),
  entry('Back cover', 20),
];
const BY_DANGER = entry('Lairs by danger', null, [entry('Deeps', 12), entry('Fen', 4), entry('Marsh', 3)]);

describe('the lists of an outline that name earlier pages again', () => {
  it('are the sections that lead nowhere themselves and whose every entry leads back before what the sections ahead reached', () => {
    expect(titles([...CHAPTERS, BY_DANGER])).toEqual(['Lairs by danger', 'Deeps', 'Fen', 'Marsh']);
    expect(titles(CHAPTERS)).toEqual([]);
  });

  it('may hold many more entries than the book\'s own chapters', () => {
    const long = entry('Index of creatures', null, Array.from({ length: 60 }, (_, at) => entry(`Creature ${at}`, 3 + (at % 10))));
    expect(indexEntries([...CHAPTERS, long]).size).toBe(61);
  });

  it('are not a chapter that leads nowhere itself while its entries go on through the book', () => {
    expect(titles([entry('Cover', 0), entry('Creatures A to Z', null, [entry('Asp', 4), entry('Bat', 9)]), entry('Appendix', 14)])).toEqual([]);
  });

  it('are not the chapters after one of whose entries leads far ahead', () => {
    const ahead = [entry('Classes', 3, [entry('Warden', 4), entry('Warden spells', 18)]), entry('Origins', 8, [entry('Marshfolk', 9)]), entry('Spells', 16, [entry('Warden spells', 18)])];
    expect(titles(ahead)).toEqual([]);
  });

  it('are none where the outline has no sections, or a single one', () => {
    expect([titles([entry('Asp', 3), entry('Bat', 2), entry('Cat', 1)]), titles([entry('Book', 0, [entry('Later', 9), entry('Earlier', 2)])])]).toEqual([[], []]);
  });
});
