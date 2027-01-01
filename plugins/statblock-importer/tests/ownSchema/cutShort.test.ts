import { describe, expect, it } from 'vitest';
import { detectRecords } from '../../src/detect/detectRecords';
import { isCutShort } from '../../src/ownSchema/cutShort';
import type { BoxBook, BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { FACES, LineBook } from '../support/bookLines';

/** A creature that ends in a sentence over two lines and a table of two, then another creature. */
function page(): BoxBook {
  const book = new LineBook();
  book.line(['Marsh Goblin', FACES.name]).line(['Health:', FACES.label], [' 9 ', FACES.body])
    .line(['It waits under the bridge until the last of', FACES.body]).line(['them has crossed it.', FACES.body]).gap(14)
    .line(['Club 12 30 40', FACES.body]).line(['Net 14 20 10', FACES.body]).gap(14)
    .line(['Reed Wraith', FACES.name]).line(['Health:', FACES.label], [' 7 ', FACES.body]);
  return boxBookOf(book.lines, detectRecords(book.lines));
}
const book = page();
const to = (last: number, first = 0): BoxedStatblock => {
  const rects = book.lines.slice(first, last + 1).map(({ bbox }) => bbox);
  return { parts: [{ page: 0, rect: [Math.min(...rects.map((rect) => rect[0])) - 4, (rects[0]?.[1] ?? 0) - 2, Math.max(...rects.map((rect) => rect[2])) + 4, (rects.at(-1)?.[3] ?? 0) + 2] }] };
};

describe('a frame', () => {
  it.each([['inside a sentence', 2, true], ['at its end', 3, false], ['inside a table', 4, true], ['before the next name', 5, false]] as const)('that ends %s: %s, %s', (_, last, short) => {
    expect(isCutShort(book, to(last), [])).toBe(short);
  });

  it('is not cut short where another one goes on, nor at the foot of the page', () => {
    expect(isCutShort(book, to(2), [to(3, 3)])).toBe(false);
    expect(isCutShort(book, to(7, 6), [])).toBe(false);
  });

  it('is cut short where the box printed round it holds more', () => {
    const boxed: BoxBook = { ...book, lines: book.lines.map((line) => ({ ...line, container: 'c1' as unknown as typeof line.container })) };
    expect([isCutShort(boxed, to(3), []), isCutShort(boxed, to(7, 6), [])]).toEqual([true, false]);
  });
});
