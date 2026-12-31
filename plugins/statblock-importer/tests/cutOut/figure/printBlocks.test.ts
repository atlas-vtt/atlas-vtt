import { describe, expect, it } from 'vitest';
import { besidePrint, onPrint, printBlocks } from '../../../src/cutOut/figure/printBlocks';
import type { Rect } from '../../../src/geometry/rect';

const PAGE = { width: 1000, height: 1000 };
const FRAMED: Rect = [100, 100, 300, 300];
/** `count` lines ten high, five apart, from `top` on. */
const column = (left: number, right: number, top: number, count: number): Rect[] => Array.from({ length: count }, (_, line) => [left, top + line * 15, right, top + line * 15 + 10]);

describe('print in the way of a figure', () => {
  it('is lines that stand in a block, not a caption of two, a label or one line in pieces', () => {
    const label: Rect[] = [[120, 500, 150, 510], [155, 500, 190, 510], [195, 500, 230, 510], [120, 515, 230, 525]];
    const blocks = printBlocks([...column(100, 200, 100, 6), ...column(400, 480, 100, 2), ...label]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toHaveLength(6);
    expect([onPrint(blocks, 150, 112), onPrint(blocks, 440, 105), onPrint(blocks, 135, 505)]).toEqual([true, false, false]);
  });

  it('keeps two columns apart, each a block of its own', () => {
    expect(printBlocks([...column(0, 90, 0, 5), ...column(110, 200, 4, 5)])).toHaveLength(2);
  });

  it('moves the square off a column to the picture beside it, as far as the page goes', () => {
    const [x0, y0, x1, y1] = besidePrint(FRAMED, printBlocks(column(105, 210, 90, 16)), PAGE);
    expect([Math.abs(x0 - 210) < 6, y0, Math.round(x1 - x0), y1]).toEqual([true, 100, 200, 300]);
    expect(besidePrint(FRAMED, printBlocks(column(105, 210, 90, 16)), { width: 350, height: 1000 })[2]).toBe(350);
    const above = besidePrint(FRAMED, printBlocks(column(90, 310, 200, 9)), PAGE);
    expect([Math.abs(above[3] - 195) < 6, above[0], above[2], above[3] - above[1] > 190]).toEqual([true, 100, 300, true]);
  });

  it('keeps to what lies between two columns', () => {
    const [x0, , x1] = besidePrint(FRAMED, printBlocks([...column(90, 140, 90, 16), ...column(260, 310, 90, 16)]), PAGE);
    expect([Math.abs(x0 - 140) < 6, Math.abs(x1 - 260) < 6]).toEqual([true, true]);
  });

  it('leaves the square as it is without print, and with a caption over the art', () => {
    expect(besidePrint(FRAMED, [], PAGE)).toEqual(FRAMED);
    expect(besidePrint(FRAMED, printBlocks(column(150, 250, 270, 2)), PAGE)).toEqual(FRAMED);
    expect(besidePrint(FRAMED, printBlocks(column(400, 500, 100, 9)), PAGE)).toEqual(FRAMED);
  });

  it('leaves the square as it is where all of it is print', () => {
    expect(besidePrint(FRAMED, printBlocks(column(0, 500, 0, 30)), PAGE)).toEqual(FRAMED);
  });
});
