import { describe, expect, it } from 'vitest';
import { detectRecords } from '../../src/detect/detectRecords';
import type { BookLine } from '../../src/detect/detectTypes';
import { withWholeLines } from '../../src/ownSchema/wholeLines';
import { linesInside } from '../../src/textReader/teach/boxes/boxedRecords';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import { boxBookOf } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { FACES, LineBook } from '../support/bookLines';

/** Two creatures under a paragraph; the second says its name again in its last line. */
function page(): ReturnType<typeof boxBookOf> {
  const book = new LineBook();
  book.line(['The path is wet and nobody keeps it, and those', FACES.body]).line(['who walk it walk alone until the bridge.', FACES.body]).gap(12);
  for (const [name, last] of [['Marsh Goblin', 'Bites twice.'], ['Reed Wraith', 'Reed Wraith 12 30']] as const) {
    book.line([name, FACES.name]).line(['Small swamp thing, wary', FACES.tier]).gap(20)
      .line(['Health:', FACES.label], [' 9 ', FACES.body]).line(['Armour:', FACES.label], [' 2 ', FACES.body]).gap(14).line([last, FACES.body]).gap(12);
  }
  return boxBookOf(book.lines, detectRecords(book.lines));
}

const book = page();
const at = (text: string): number => book.lines.findIndex((line) => line.text.startsWith(text));
/** A frame round the lines numbered so, both included, a little outside their ink. */
function round(from: number, to: number): BoxedStatblock {
  const rects = book.lines.slice(from, to + 1).map((line: BookLine) => line.bbox);
  return { parts: [{ page: 0, rect: [Math.min(...rects.map((rect) => rect[0])) - 4, (rects[0]?.[1] ?? 0) - 2, Math.max(...rects.map((rect) => rect[2])) + 4, (rects.at(-1)?.[3] ?? 0) + 2] }] };
}
const texts = (frame: BoxedStatblock): string[] => linesInside(book.lines, frame).map((line) => line.text.trim());
const all = (from: number, to: number): string[] => book.lines.slice(from, to + 1).map((line) => line.text.trim());
const [goblin, wraith, last] = [at('Marsh Goblin'), at('Reed Wraith'), book.lines.length - 1];

describe('a frame fitted to a box', () => {
  it('has the name and the line under it again where it was cut to the numbers below them', () => {
    expect(texts(withWholeLines(book, round(goblin, goblin + 4), round(goblin + 2, goblin + 4), []))).toEqual(all(goblin, goblin + 4));
  });

  it('has the last line again, which says the name once more', () => {
    expect(texts(withWholeLines(book, round(wraith, last), round(wraith, last - 1), []))).toEqual(all(wraith, last));
  });

  it('leaves to another statblock what is in its frame, and its name and all under it where nobody framed it', () => {
    const drawn = round(goblin, wraith + 2);
    const frame = round(goblin, goblin + 4);
    expect(withWholeLines(book, drawn, frame, [])).toEqual(frame);
    expect(withWholeLines(book, round(goblin + 4, last), round(wraith, last), [frame])).toEqual(round(wraith, last));
  });

  it('leaves out text that only runs on into the box', () => {
    const frame = round(goblin, goblin + 4);
    expect(withWholeLines(book, round(1, goblin + 4), frame, [])).toEqual(frame);
    expect(texts(withWholeLines(book, round(0, goblin + 4), frame, []))).toEqual(all(0, goblin + 4));
  });

  it('is left as it is where it holds every line of the box', () => {
    expect(withWholeLines(book, round(goblin, goblin + 4), round(goblin, goblin + 4), [])).toEqual(round(goblin, goblin + 4));
  });
});
