import { describe, expect, it } from 'vitest';
import type { Rect, ResizeEdge } from '../../src/panels/panelGeometry';
import { reshape, resizeShaped, shapeRect, type PanelShape, type ShapedBox } from '../../src/panels/panelShape';

const FRAME = { width: 1600, height: 1000 };
/** One page of 600 by 800 points, and two of them with a spine of 4 px. */
const PAGE: PanelShape = { ratio: 0.75, gap: 0 };
const SPREAD: PanelShape = { ratio: 1.5, gap: 4 };

const middle = (rect: Rect): [number, number] => [rect.x + rect.width / 2, rect.y + rect.height / 2];

describe('a box given a shape', () => {
  it('keeps its middle and its height, and its width follows', () => {
    const rect = { x: 300, y: 150, width: 1000, height: 700 };
    expect(shapeRect(rect, PAGE, FRAME)).toEqual({ x: 537.5, y: 150, width: 525, height: 700 });
    expect(shapeRect(rect, SPREAD, FRAME)).toEqual({ x: 273, y: 150, width: 1054, height: 700 });
  });

  it('stays inside the layer: shrunk where it would be taller or wider than it, moved in where it would stand out', () => {
    expect(shapeRect({ x: 0, y: 0, width: 900, height: 1200 }, PAGE, FRAME)).toEqual({ x: 75, y: 0, width: 750, height: 1000 });
    expect(shapeRect({ x: 0, y: 0, width: 1600, height: 1000 }, { ratio: 2, gap: 4 }, FRAME)).toEqual({ x: 0, y: 101, width: 1600, height: 798 });
    expect(shapeRect({ x: 1300, y: 600, width: 525, height: 700 }, PAGE, FRAME)).toEqual({ x: 1075, y: 300, width: 525, height: 700 });
  });

  it('is never smaller than the smallest panel in width or height, and keeps its shape there', () => {
    expect(shapeRect({ x: 500, y: 300, width: 200, height: 200 }, PAGE, FRAME)).toMatchObject({ width: 480, height: 640 });
    expect(shapeRect({ x: 500, y: 300, width: 200, height: 200 }, SPREAD, FRAME)).toMatchObject({ width: 544, height: 360 });
  });

  it('fits a layer smaller than the smallest panel, in its shape', () => {
    expect(shapeRect({ x: 0, y: 0, width: 525, height: 700 }, PAGE, { width: 1000, height: 600 })).toEqual({ x: 37.5, y: 0, width: 450, height: 600 });
  });
});

describe('a shaped box resized by an edge or a corner', () => {
  const start = { x: 400, y: 200, width: 450, height: 600 };
  const cases: [ResizeEdge, number, number, Rect][] = [
    ['e', 75, 0, { x: 400, y: 150, width: 525, height: 700 }],
    ['w', -75, 0, { x: 325, y: 150, width: 525, height: 700 }],
    ['s', 0, 100, { x: 362.5, y: 200, width: 525, height: 700 }],
    ['n', 0, -100, { x: 362.5, y: 100, width: 525, height: 700 }],
    ['se', 75, 20, { x: 400, y: 200, width: 525, height: 700 }],
    ['sw', -10, 100, { x: 325, y: 200, width: 525, height: 700 }],
    ['ne', 75, 0, { x: 400, y: 100, width: 525, height: 700 }],
    ['nw', 0, -100, { x: 325, y: 100, width: 525, height: 700 }],
  ];
  for (const [edge, dx, dy, expected] of cases) {
    it(`keeps its shape and the edges opposite ${edge}`, () => {
      expect(resizeShaped(start, edge, dx, dy, FRAME, PAGE)).toEqual(expected);
    });
  }

  it('keeps the width of the spine as two pages grow', () => {
    const spread = { x: 200, y: 200, width: 1054, height: 700 };
    expect(resizeShaped(spread, 'se', 0, 100, FRAME, SPREAD)).toEqual({ x: 200, y: 200, width: 1204, height: 800 });
  });

  it('stops at the smallest panel, in its shape', () => {
    expect(resizeShaped({ x: 400, y: 100, width: 600, height: 800 }, 'se', -500, -500, FRAME, PAGE)).toEqual({ x: 400, y: 100, width: 480, height: 640 });
  });

  it('stops at the layer\'s edge, in its shape, the edges opposite where they were', () => {
    expect(resizeShaped({ x: 400, y: 100, width: 600, height: 800 }, 'se', 0, 500, FRAME, PAGE)).toEqual({ x: 400, y: 100, width: 675, height: 900 });
    expect(resizeShaped({ x: 1000, y: 100, width: 450, height: 600 }, 'e', 400, 0, FRAME, PAGE)).toEqual({ x: 1000, y: 0, width: 600, height: 800 });
  });
});

describe('a panel whose shape changes', () => {
  const plain = { x: 300, y: 150, width: 1000, height: 700 };
  const opened: ShapedBox = { rect: plain, shape: null, memory: { at: plain, other: null } };

  it('takes the pages\' shape around its middle at its height, or the height a shaped panel was last left at', () => {
    expect(reshape(opened, PAGE, FRAME, null)?.rect).toEqual({ x: 537.5, y: 150, width: 525, height: 700 });
    const kept = reshape(opened, PAGE, FRAME, 900)?.rect;
    expect([kept?.width, kept?.height, kept && middle(kept)]).toEqual([675, 900, middle(plain)]);
  });

  it('changes nothing for the shape it has', () => {
    const shaped = reshape(opened, PAGE, FRAME, null);
    expect(shaped && reshape(shaped, { ...PAGE }, FRAME, null)).toBeNull();
  });

  it('gets its box back as it leaves the shape where it was put, and its shaped box back as it takes the shape again', () => {
    const shaped = reshape(opened, PAGE, FRAME, null);
    const left = shaped && reshape(shaped, null, FRAME, null);
    expect(left?.rect).toEqual(plain);
    expect(left && reshape(left, PAGE, FRAME, 900)?.rect).toEqual(shaped?.rect);
  });

  it('takes a box of the size it had before from the top left it was moved to, and a new shaped box from a moved plain one', () => {
    const shaped = reshape(opened, PAGE, FRAME, null)!;
    const moved = { ...shaped, rect: { ...shaped.rect, x: 100, y: 50 } };
    const left = reshape(moved, null, FRAME, null)!;
    expect(left.rect).toEqual({ x: 100, y: 50, width: 1000, height: 700 });
    const again = reshape({ ...left, rect: { ...left.rect, x: 200 } }, PAGE, FRAME, 900)!;
    expect(again.rect).toEqual({ x: 437.5, y: 50, width: 525, height: 700 });
  });

  it('keeps its height as the shape changes to another, and leaves the shape for the box it had before the first', () => {
    const single = reshape(opened, PAGE, FRAME, null)!;
    const spread = reshape(single, SPREAD, FRAME, null)!;
    expect([spread.rect.height, spread.rect.width, middle(spread.rect)]).toEqual([700, 1054, middle(single.rect)]);
    expect(reshape(spread, null, FRAME, null)?.rect).toEqual(plain);
  });
});
