import { describe, expect, it } from 'vitest';
import { shrinkOversizedRuns, type SizedLine } from '../../src/source/oversizedRuns';

/** A line of `text` at `size` from `x` on the baseline `y`, each letter half its size wide; its last `large` letters set at `by` times the size. */
function line(text: string, y: number, { size = 10, x = 50, large = 0, by = 4, horizontal = true }: { size?: number; x?: number; large?: number; by?: number; horizontal?: boolean } = {}): SizedLine {
  const boxes: number[] = [];
  const sizes: number[] = [];
  const baselines: number[] = [];
  let at = x;
  [...text].forEach((_, index) => {
    const own = index >= text.length - large ? size * by : size;
    boxes.push(at, y - own * 0.9, at + own * 0.5, y + own * 0.2);
    sizes.push(own);
    baselines.push(y);
    at += own * 0.5;
  });
  return { text, boxes, sizes, baselines, horizontal };
}
const right = (each: SizedLine): number => Math.max(...each.boxes.filter((_, at) => at % 4 === 2));
const top = (each: SizedLine): number => Math.min(...each.boxes.filter((_, at) => at % 4 === 1));

/** A scanned page as its reading program wrote it: the last word of every line four times the line's size. */
const scanned = (): SizedLine[] => Array.from({ length: 12 }, (_, at) => line('the mire takes them home', 100 + at * 14, { large: 4 }));

describe('the words a scanned page\'s text layer sets far too large', () => {
  it('are put back to their line\'s size where they start, so no box reaches over the lines above or past the line\'s end', () => {
    const lines = scanned();
    const plain = line('the mire takes them home', 100);
    expect([right(lines[0]!), top(lines[0]!)]).toEqual([50 + 20 * 5 + 4 * 20, 100 - 36]);
    expect(shrinkOversizedRuns(lines)).toEqual(lines.map(() => true));
    lines.forEach((each, at) => {
      expect(right(each)).toBeCloseTo(right(plain), 5);
      expect(top(each)).toBeCloseTo(100 + at * 14 - 9, 5);
    });
  });

  it('are left alone on a page where they are the exception: a book set as a PDF with a large word or two', () => {
    const lines = [...Array.from({ length: 30 }, (_, at) => line('the mire takes them home', 100 + at * 14)), line('the mire takes them home', 600, { large: 4 }), line('the mire takes them home', 620, { large: 4 })];
    const before = lines.map((each) => [...each.boxes]);
    expect(shrinkOversizedRuns(lines).some(Boolean)).toBe(false);
    expect(lines.map((each) => each.boxes)).toEqual(before);
  });

  it('do not count where a single letter is set large, though on a scanned page such a letter is put back too', () => {
    const initials = Array.from({ length: 12 }, (_, at) => line('the mire takes them home', 100 + at * 14, { large: 1 }));
    expect(shrinkOversizedRuns(initials).some(Boolean)).toBe(false);
    const mixed = [...scanned(), line('the mire takes them a', 300, { large: 1 })];
    expect(shrinkOversizedRuns(mixed).at(-1)).toBe(true);
  });

  it('leave lines set upright or of too few letters, and letters only a little larger', () => {
    const lines = [...scanned(), line('the mire takes them home', 300, { large: 4, horizontal: false }), line('abc', 320, { large: 2 }), line('the mire takes them home', 340, { large: 4, by: 1.5 })];
    expect(shrinkOversizedRuns(lines).slice(-3)).toEqual([false, false, false]);
  });

  it('are put back where one is a line of its own, a paragraph\'s last word, lying over the lines above; a heading, large too, lies over none and stays', () => {
    const lastWord = line('home', 100 + 12 * 14, { size: 40 });
    const heading = line('The Mire', 60, { size: 24 });
    const lines = [heading, ...scanned(), lastWord];
    const changed = shrinkOversizedRuns(lines);
    expect([changed[0], changed.at(-1)]).toEqual([false, true]);
    expect([top(lastWord), right(lastWord)]).toEqual([100 + 12 * 14 - 9, 50 + 4 * 5]);
    expect(top(heading)).toBeCloseTo(60 - 24 * 0.9, 5);
  });

  it('are put back in a table whose every cell is set too large, by the room up to the row above', () => {
    // Four rows 15 apart, three cells each, every one at 36: no line there has a size of its own to go by.
    const cells = [0, 1, 2, 3].flatMap((row) => [60, 200, 340].map((x) => line('cell', 100 + row * 15, { size: 36, x })));
    const changed = shrinkOversizedRuns(cells);
    // The first row lies over no baseline and stays; the rows under it come to 0.85 of the 15 between rows.
    expect(changed).toEqual([false, false, false, ...Array.from({ length: 9 }, () => true)]);
    const size = 15 * 0.85;
    cells.slice(3).forEach((cell, at) => {
      const baseline = 100 + (Math.floor(at / 3) + 1) * 15;
      expect(top(cell)).toBeCloseTo(baseline - size * 0.9, 5);
      expect(right(cell) - (cell.boxes[0] ?? 0)).toBeCloseTo(4 * size * 0.5, 5);
    });
  });
});
