import { describe, expect, it } from 'vitest';
import type { BookLine } from '../../src/detect/detectTypes';
import { detectRecords } from '../../src/detect/detectRecords';
import { unionAll } from '../../src/geometry/rect';
import { holdsTwoNames } from '../../src/ownSchema/twoNames';
import type { BoxBook, BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { FACES, LineBook } from '../support/bookLines';

/** Creatures told in prose, whose lines share no label: only how their names are set tells one from the next. */
const NAMES = ['Marsh Goblin', 'Reed Wraith', 'Bog Troll', 'Mud Hound'];
const TOLD = ['It lives by the old weir and takes what the water brings.', 'It has no face, and those who ask it for one lose theirs.', 'It counts the stones of the bridge and is never done.', 'It digs where nobody buried anything, and finds it.'];

function told(heading?: string): { readonly book: BoxBook; readonly frame: (from: number, to: number) => BoxedStatblock } {
  const lines = new LineBook();
  NAMES.forEach((name, at) => {
    lines.line([name, FACES.name]).line([TOLD[at] ?? '', FACES.body]).line(['Nobody who saw it came back to tell of it twice.', FACES.body]);
    if (heading) lines.line([`${heading} ${at}`, FACES.name]).line(['A coin and a tooth.', FACES.body]);
    lines.gap(14);
  });
  const book = boxBookOf(lines.lines, detectRecords(lines.lines));
  const startOf = (at: number): number => (at >= NAMES.length ? book.lines.length : book.lines.findIndex((line) => line.text === NAMES[at]));
  const frame = (from: number, to: number): BoxedStatblock => {
    const own: readonly BookLine[] = book.lines.slice(startOf(from), startOf(to + 1));
    return { parts: [{ page: 0, rect: unionAll(own.map((line) => line.bbox)) ?? [0, 0, 0, 0] }] };
  };
  return { book, frame };
}

describe('a frame that holds the names of two statblocks', () => {
  it('is told by a second line set as names are, where the others hold one each', () => {
    const { book, frame } = told();
    expect(holdsTwoNames(book, frame(0, 1), [frame(2, 2), frame(3, 3)])).toBe(true);
    expect(holdsTwoNames(book, frame(0, 0), [frame(2, 2), frame(3, 3)])).toBe(false);
  });

  it('is not told by a heading that stands in every statblock of the book', () => {
    const { book, frame } = told('Hoard');
    expect(holdsTwoNames(book, frame(0, 0), [frame(1, 1), frame(2, 2), frame(3, 3)])).toBe(false);
  });

  it('is told by the words both print before their values where no other statblock is known', () => {
    const lines = new LineBook();
    for (const [name, one, two] of [['Marsh Goblin', 'Brawl 3', 'Grit 4'], ['Reed Wraith', 'Brawl 5', 'Grit 2']] as const) lines.line([name, FACES.name]).line([one, FACES.body]).line([two, FACES.body]).line(['Gear', FACES.name]).line(['A coin and a tooth.', FACES.body]).gap(14);
    const book = boxBookOf(lines.lines, detectRecords(lines.lines));
    const around = (own: readonly BookLine[]): BoxedStatblock => ({ parts: [{ page: 0, rect: unionAll(own.map((line) => line.bbox)) ?? [0, 0, 0, 0] }] });
    expect(holdsTwoNames(book, around(book.lines), [])).toBe(true);
    expect(holdsTwoNames(book, around(book.lines.slice(0, 5)), [])).toBe(false);
  });

  it('is not told by a line set so where no other statblock is known to compare with', () => {
    const { book, frame } = told('Hoard');
    expect(holdsTwoNames(book, frame(0, 0), [])).toBe(false);
  });
});
