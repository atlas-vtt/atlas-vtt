import { describe, expect, it } from 'vitest';
import { boxAround, boxesAround, usualWidths } from '../../src/scan/pixels/boxAround';
import type { EdgeRun, PageEdges } from '../../src/scan/scanTypes';

function vertical(x: number, y0: number, y1: number): EdgeRun {
  return { x0: x, x1: x, y0, y1, kind: 'dip' };
}

function horizontal(y: number, x0: number, x1: number): EdgeRun {
  return { x0, x1, y0: y, y1: y, kind: 'dip' };
}

/**
 * A page 1100 wide with two boxes side by side. The left one (x 100 to 520, y 200 to 900) has a
 * rule inside it at y 420 and a neighbouring column's edge further left; the right one
 * (x 580 to 1000, y 200 to 600) has no line at its bottom.
 */
const edges: PageEdges = {
  scale: 2,
  width: 1100,
  height: 1500,
  vertical: [vertical(40, 100, 1400), vertical(100, 200, 900), vertical(520, 200, 900), vertical(580, 200, 600), vertical(1000, 200, 590)],
  horizontal: [horizontal(200, 100, 520), horizontal(420, 110, 510), horizontal(900, 100, 520), horizontal(200, 580, 1000), horizontal(60, 40, 1060)],
};

describe('the box around an anchor', () => {
  it('takes the nearest sides and the lines the sides end at', () => {
    expect(boxAround(115, 300, edges)).toEqual({ kind: 'box', x0: 100, x1: 520, y0: 200, y1: 900, anchorY: 300, borders: [true, true] });
  });

  it('passes a rule inside the box, which the sides go on beyond', () => {
    expect(boxAround(115, 500, edges)).toMatchObject({ y0: 200, y1: 900 });
  });

  it('ends at the sides where no line closes the box', () => {
    expect(boxAround(595, 300, edges)).toEqual({ kind: 'box', x0: 580, x1: 1000, y0: 200, y1: 590, anchorY: 300, borders: [true, false] });
  });

  it('finds none without a side near the left of the anchor', () => {
    expect(boxAround(300, 300, edges)).toEqual({ kind: 'miss', why: 'no-left' });
  });

  it('finds none without a side to the right', () => {
    expect(boxAround(1010, 300, edges)).toEqual({ kind: 'miss', why: 'no-right' });
  });

  it('gives each box once, however many anchors lie in it', () => {
    const anchors = [{ x: 115, y: 300 }, { x: 115, y: 340 }, { x: 595, y: 300 }, { x: 300, y: 300 }, { x: 595, y: 330 }];
    expect(boxesAround(anchors, edges).map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 }))).toEqual([{ x0: 100, y0: 200, x1: 520, y1: 900 }, { x0: 580, y0: 200, x1: 1000, y1: 590 }]);
  });
});

describe('usual widths', () => {
  it('are the middle widths of the classes at least four boxes fall in', () => {
    expect(usualWidths([420, 421, 419, 422, 423, 910, 300])).toEqual([421]);
    expect(usualWidths([420, 421, 419])).toEqual([]);
  });

  it('need a share of all the boxes too', () => {
    const few = Array.from({ length: 40 }, () => 420);
    const many = Array.from({ length: 60 }, () => 420);
    expect(usualWidths([...few, 910, 911, 909, 912])).toEqual([420, 911]);
    expect(usualWidths([...many, 910, 911, 909, 912])).toEqual([420]);
  });

  it('let a later run be the right side where the nearest makes an unusual width', () => {
    // art over the left box draws an edge of its own at x 400
    const withArt = { ...edges, vertical: [...edges.vertical, vertical(400, 250, 500)] };
    expect(boxAround(115, 300, withArt)).toMatchObject({ x0: 100, x1: 400 });
    expect(boxAround(115, 300, withArt, [420])).toMatchObject({ x0: 100, x1: 520 });
    expect(boxAround(115, 300, withArt, [300])).toMatchObject({ x0: 100, x1: 400 });
    expect(boxAround(115, 300, withArt, [700])).toMatchObject({ x0: 100, x1: 400 });
  });
});

describe('frames no anchor claimed', () => {
  /** The left box again, and beside it a frame as wide (x 580 to 1000, y 200 to 800), closed at top and bottom. */
  const page: PageEdges = {
    scale: 2,
    width: 1100,
    height: 1500,
    vertical: [vertical(100, 200, 900), vertical(520, 200, 900), vertical(580, 200, 800), vertical(1000, 200, 800)],
    horizontal: [horizontal(200, 100, 520), horizontal(900, 100, 520), horizontal(200, 580, 1000), horizontal(800, 580, 1000)],
  };

  it('are found beside a statblock when they are as wide as it', () => {
    expect(boxesAround([{ x: 115, y: 300 }], page).map(({ x0, y0, x1, y1, continuation }) => ({ x0, y0, x1, y1, continuation }))).toEqual([
      { x0: 100, y0: 200, x1: 520, y1: 900, continuation: false },
      { x0: 580, y0: 200, x1: 1000, y1: 800, continuation: true },
    ]);
  });

  it('are none on a page without a statblock', () => {
    expect(boxesAround([], page)).toEqual([]);
  });

  it('are none when of another width, or open at an end', () => {
    const narrow = { ...page, vertical: [...page.vertical.slice(0, 3), vertical(800, 200, 800)], horizontal: [...page.horizontal.slice(0, 2), horizontal(200, 580, 800), horizontal(800, 580, 800)] };
    expect(boxesAround([{ x: 115, y: 300 }], narrow)).toHaveLength(1);
    const open = { ...page, horizontal: page.horizontal.slice(0, 3) };
    expect(boxesAround([{ x: 115, y: 300 }], open)).toHaveLength(1);
  });
});

