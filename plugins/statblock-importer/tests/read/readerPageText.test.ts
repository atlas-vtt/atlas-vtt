import { describe, expect, it } from 'vitest';
import type { ReaderLine } from '../../src/read/readerTypes';
import { findMarks, highlightAt, highlightBeside, selectionOf } from '../../src/ui/read/pageText';
import { focusReducer, IDLE, type ReaderFocus } from '../../src/ui/read/readerFocus';
import { layoutLine } from '../../src/ui/read/textLayout';

/** A line set in a font whose every character is 6 points wide and 10 high, its top at `top`. */
function line(text: string, first: number, top: number, left = 72): ReaderLine {
  const boxes = Array.from(text).flatMap((_, index) => [left + index * 6, top, left + (index + 1) * 6, top + 10]);
  return { text, first, boxes, box: [left, top, left + text.length * 6, top + 10], dir: [1, 0] };
}

const PAGE = { lines: [line('Open the gate', 0, 100), line('of the old mill.', 13, 112)] };

describe('a selection on a page', () => {
  it('is the text it covers on one line, and a box per line without the white space at the ends', () => {
    // From "gate" (index 9) to "old" (index 23, the end left out after it).
    expect(selectionOf(PAGE, 4, 9, 23)).toEqual({ page: 4, text: 'gate of the old', rects: [[126, 100, 150, 110], [72, 112, 132, 122]] });
  });

  it('is nothing where it covers no text', () => {
    expect(selectionOf(PAGE, 0, 5, 5)).toBeNull();
    expect(selectionOf(PAGE, 0, 4, 5)).toBeNull();
    expect(selectionOf(PAGE, 0, 99, 120)).toBeNull();
  });
});

describe('a click on a highlight', () => {
  it('finds the last made of the highlights under it', () => {
    const under = { id: 'a', page: 0, rects: [[70, 100, 200, 112] as const], text: 'x', color: 'yellow' as const, createdAt: 1 };
    const over = { ...under, id: 'b', rects: [[120, 98, 150, 114] as const] };
    expect(highlightAt([under, over], { x: 130, y: 105 })?.id).toBe('b');
    expect(highlightAt([under, over], { x: 80, y: 105 })?.id).toBe('a');
    expect(highlightAt([under, over], { x: 80, y: 140 })).toBeNull();
  });
});

describe('the matches of a search on a page', () => {
  it('are found across lines, without regard to case, each as its line boxes', () => {
    expect(findMarks(PAGE, 'GATE OF')).toEqual([[[126, 100, 150, 110], [72, 112, 84, 122]]]);
    expect(findMarks(PAGE, 'the')).toHaveLength(2);
    expect(findMarks(PAGE, '')).toEqual([]);
  });

  it('highlight separated multi-word terms and exact quoted phrases', () => {
    // Separated words highlight each word individually.
    expect(findMarks(PAGE, 'gate mill')).toEqual([[[126, 100, 150, 110]], [[138, 112, 162, 122]]]);
    // Quoted phrase highlights only the exact phrase.
    expect(findMarks(PAGE, '"old mill"')).toEqual([[[114, 112, 162, 122]]]);
    expect(findMarks(PAGE, '"gate mill"')).toEqual([]);
  });
});

describe('a highlight beside a new one', () => {
  // PAGE: "Open the gate" (0 to 12) and "of the old mill." (13 to 28).
  const over = (from: number, to: number) => selectionOf(PAGE, 4, from, to)!.rects;
  const word = { page: 4, rects: selectionOf(PAGE, 4, 5, 8)!.rects };
  const sentence = { page: 4, rects: selectionOf(PAGE, 4, 0, 29)!.rects };

  it('is gone where the new one covers it whole: the same text, or a longer one around it', () => {
    expect(highlightBeside(PAGE, word, over(5, 8))).toEqual([]);
    expect(highlightBeside(PAGE, word, over(0, 13))).toEqual([]);
  });

  it('stays as it is where the two share no text, also when they stand on the same line', () => {
    expect(highlightBeside(PAGE, word, over(9, 13))).toBeNull();
    expect(highlightBeside(PAGE, word, over(13, 29))).toBeNull();
  });

  it('keeps the text the new one leaves: its start, its end, or both as two stretches', () => {
    expect(highlightBeside(PAGE, sentence, over(9, 29))?.map((left) => left.text)).toEqual(['Open the']);
    expect(highlightBeside(PAGE, sentence, over(0, 8))?.map((left) => left.text)).toEqual(['gate of the old mill.']);
    const split = highlightBeside(PAGE, sentence, over(5, 8));
    expect(split?.map((left) => left.text)).toEqual(['Open', 'gate of the old mill.']);
    // What is left and the new one share no character box.
    expect(split?.flatMap((left) => left.rects)).toEqual([[72, 100, 96, 110], [126, 100, 150, 110], [72, 112, 168, 122]]);
  });
});

describe('the text layer of a line', () => {
  it('merges contiguous words into one run with letter-spacing matching its printed width', () => {
    const spans = layoutLine(line('Open the gate', 0, 100), (text) => text.length * 50);
    expect(spans.map((each) => [each.text, each.first, each.x])).toEqual([['Open the gate', 0, 72]]);
    // "Open the gate" is 13 chars = 78 points wide; at a size of 8.5 points the font sets it 13 × 50 × 0.085 = 55.25 wide.
    expect(spans[0]?.scaleX).toBeCloseTo(78 / 55.25);
    expect(spans[0]?.size).toBeCloseTo(8.5);
    expect(spans[0]?.letterSpacing).toBeCloseTo((78 - 55.25) / (13 * 8.5));
  });

  it('trims a space box reaching into the next word without overlapping runs', () => {
    // "the" follows "Open" at 102, and a wide gap after it splits runs without letting the space reach past "the".
    const reaching = line('Open the gate', 0, 100);
    const boxes = [...reaching.boxes];
    boxes[4 * 4 + 2] = 108;
    const spans = layoutLine({ ...reaching, boxes }, (text) => text.length * 50);
    expect(spans).toHaveLength(1);
    expect(spans[0]?.x).toBe(72);
    expect((spans[0]?.x ?? 0) + (spans[0]?.scaleX ?? 0) * ((13 * 50 * (spans[0]?.size ?? 0)) / 100)).toBeCloseTo(150);
  });

  it('splits into separate runs across a wide gap without stretching across the empty space', () => {
    // The next word stands 30 points further right than the space's box ends: the gap between them is no part of either.
    const apart = line('Open the', 0, 100);
    const boxes = [...apart.boxes];
    for (let at = 5 * 4; at < boxes.length; at += 4) {
      boxes[at] = (boxes[at] ?? 0) + 30;
      boxes[at + 2] = (boxes[at + 2] ?? 0) + 30;
    }
    const spans = layoutLine({ ...apart, boxes }, (text) => text.length * 50);
    expect(spans.map((each) => [each.text, each.first, each.x])).toEqual([['Open ', 0, 72], ['the', 5, 132]]);
    const [open] = spans;
    expect((open?.x ?? 0) + (open?.scaleX ?? 0) * ((5 * 50 * (open?.size ?? 0)) / 100)).toBeCloseTo(102);
  });

  it('falls back to scaleX when stretch falls outside the letter-spacing range', () => {
    const spans = layoutLine(line('Open the gate', 0, 100), (text) => text.length * 20);
    expect(spans[0]?.letterSpacing).toBeNull();
    expect(spans[0]?.scaleX).toBeGreaterThan(2);
  });

  it('omits standalone whitespace-only lines and records exact printed width on each run', () => {
    expect(layoutLine(line('\t', 0, 100), () => 50)).toEqual([]);
    expect(layoutLine(line('   ', 0, 100), () => 50)).toEqual([]);
    const spans = layoutLine(line('Open the gate', 0, 100), (text) => text.length * 50);
    expect(spans[0]?.width).toBeCloseTo(78);
  });
});

describe('what the pointer did on the pages', () => {
  const selection = { page: 2, rects: [[1, 2, 3, 4] as const], text: 'gate' };

  it('selects on one page, opens a popover on release, and closes it on Escape', () => {
    const pressed = focusReducer(IDLE, { type: 'press', page: 2 });
    expect(pressed).toEqual({ kind: 'selecting', page: 2 });
    const selected = focusReducer(pressed, { type: 'select', selection });
    expect(selected).toEqual({ kind: 'selection', selection });
    expect(focusReducer(selected, { type: 'close' })).toBe(IDLE);
    expect(focusReducer(pressed, { type: 'select', selection: null })).toBe(IDLE);
  });

  it('lets a flash settle, and drops what lies on a page turned away', () => {
    const flash: ReaderFocus = focusReducer(IDLE, { type: 'flash', page: 5, rects: [] });
    expect(focusReducer(flash, { type: 'shown', pages: [5, 6] })).toBe(flash);
    expect(focusReducer(flash, { type: 'shown', pages: [7, 8] })).toBe(IDLE);
    expect(focusReducer(flash, { type: 'settle' })).toBe(IDLE);
    const open = focusReducer(flash, { type: 'open', id: 'h1', page: 5 });
    expect(focusReducer(open, { type: 'settle' })).toBe(open);
    expect(focusReducer(open, { type: 'removed', id: 'h1' })).toBe(IDLE);
  });
});
