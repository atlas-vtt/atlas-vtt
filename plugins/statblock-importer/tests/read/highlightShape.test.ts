import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { CORNER_SHARE, highlightShapes, shapesHold, type HighlightShape } from '../../src/read/highlightShape';
import type { Point } from '../../src/read/roundedOutline';
import { NO_ROOM } from '../../src/read/shapeRoom';
import { pageHighlightShapes } from '../../src/read/pageHighlightShapes';
import type { Highlight } from '../../src/read/readerTypes';

/** The area a corner's arc takes from a square corner of side `radius`, or adds to a corner turned in. */
const cut = (radius: number): number => radius * radius * (1 - Math.PI / 4);

function area(outline: readonly Point[]): number {
  let twice = 0;
  for (let at = 0; at < outline.length; at++) {
    const [ax, ay] = outline[at] ?? [0, 0];
    const [bx, by] = outline[(at + 1) % outline.length] ?? [0, 0];
    twice += ax * by - bx * ay;
  }
  return Math.abs(twice) / 2;
}

/** The corners as `x y` and which way they turn, `+` out and `-` in, clockwise from the top left. */
const corners = (shape: HighlightShape | undefined): string[] => shape?.corners.map(({ at, convex }) => `${at[0]} ${at[1]} ${convex ? '+' : '-'}`) ?? [];

/** The shape's area against the rows' area less the arcs' cut-offs and plus their fills, within what steps over the arcs miss. */
function areaHolds(shape: HighlightShape | undefined, rows: readonly Rect[]): boolean {
  if (!shape) return false;
  const rowsArea = rows.reduce((sum, [x0, y0, x1, y1]) => sum + (x1 - x0) * (y1 - y0), 0);
  const expected = shape.corners.reduce((sum, corner) => sum + (corner.convex ? -cut(corner.radius) : cut(corner.radius)), rowsArea);
  const slack = shape.corners.reduce((sum, corner) => sum + 0.03 * corner.radius * corner.radius, 0.01);
  return Math.abs(area(shape.outline) - expected) <= slack;
}

const holds = (shapes: readonly HighlightShape[], x: number, y: number): boolean => shapesHold(shapes, { x, y });

describe('a highlight\'s shape', () => {
  it('is one rounded box over one line, its radius a quarter of the line\'s height', () => {
    const [shape, ...more] = highlightShapes([[10, 100, 200, 112]], NO_ROOM);
    expect([more.length, corners(shape), shape?.corners.map((corner) => corner.radius), areaHolds(shape, [[10, 100, 200, 112]])]).toEqual([
      0, ['10 100 +', '200 100 +', '200 112 +', '10 112 +'], [3, 3, 3, 3], true,
    ]);
    // Inside the box, but in the corner its arc took off.
    expect([holds([shape!], 10.3, 100.3), holds([shape!], 11, 106), holds([shape!], 105, 100.5)]).toEqual([false, true, true]);
  });

  it('is one box over full lines, each line meeting the next halfway: no seam, no overlap', () => {
    const lines: Rect[] = [[10, 100, 200, 112], [10, 114, 200, 126], [10, 128, 200, 140]];
    const [shape, ...more] = highlightShapes(lines, NO_ROOM);
    expect([more.length, corners(shape), shape?.corners[0]?.radius, areaHolds(shape, [[10, 100, 200, 140]])]).toEqual([0, ['10 100 +', '200 100 +', '200 140 +', '10 140 +'], CORNER_SHARE * 13, true]);
    // Between two lines' boxes, where the gap was: the shape.
    expect(holds([shape!], 100, 113)).toBe(true);
  });

  it('turns in at the left of a first line that starts mid-line', () => {
    const [shape] = highlightShapes([[80, 100, 200, 112], [10, 114, 200, 126]], NO_ROOM);
    expect([corners(shape), areaHolds(shape, [[80, 100, 200, 113], [10, 113, 200, 126]])]).toEqual([['80 100 +', '200 100 +', '200 126 +', '10 126 +', '10 113 +', '80 113 -'], true]);
  });

  it('turns in at the right of a last line that ends mid-line, the notch filled round and the space past its arc left out', () => {
    const lines: Rect[] = [[10, 100, 200, 112], [10, 114, 200, 126], [10, 128, 90, 140]];
    const [shape] = highlightShapes(lines, NO_ROOM);
    const radius = CORNER_SHARE * 13;
    expect([corners(shape), areaHolds(shape, [[10, 100, 200, 113], [10, 113, 200, 127], [10, 127, 90, 140]])]).toEqual([
      ['10 100 +', '200 100 +', '200 127 +', '90 127 -', '90 140 +', '10 140 +'], true,
    ]);
    // In the notch: just past the corner the arc fills it, past the arc toward its centre it is page.
    expect([holds([shape!], 90.3, 127.3), holds([shape!], 90 + radius * 0.8, 127 + radius * 0.8), holds([shape!], 120, 135)]).toEqual([true, false, false]);
  });

  it('turns in on either side of a middle line shorter than its neighbours', () => {
    const [shape] = highlightShapes([[10, 100, 200, 112], [30, 114, 150, 126], [10, 128, 200, 140]], NO_ROOM);
    expect([corners(shape).filter((corner) => corner.endsWith('-')), areaHolds(shape, [[10, 100, 200, 113], [30, 113, 150, 127], [10, 127, 200, 140]])]).toEqual([['150 113 -', '150 127 -', '30 127 -', '30 113 -'], true]);
  });

  it('rounds a step narrower than two radii by half of it, and one too small to see not at all, with no kink', () => {
    const [narrow] = highlightShapes([[10, 100, 200, 112], [10, 114, 201, 126]], NO_ROOM);
    const [tiny] = highlightShapes([[10, 100, 200, 112], [10, 114, 200.3, 126]], NO_ROOM);
    expect([
      narrow?.corners.filter((corner) => corner.at[1] === 113).map((corner) => corner.radius), areaHolds(narrow, [[10, 100, 200, 113], [10, 113, 201, 126]]),
      tiny?.corners.filter((corner) => corner.at[1] === 113).map((corner) => corner.radius),
    ]).toEqual([[0.5, 0.5], true, [0, 0]]);
  });

  it('is two shapes over two columns, the gap between them pressing neither', () => {
    const shapes = highlightShapes([[10, 100, 90, 112], [110, 100, 190, 112], [10, 114, 90, 126], [110, 114, 190, 126]], NO_ROOM);
    // A line below another but in the other column follows it in no column.
    const apart = highlightShapes([[10, 100, 90, 112], [110, 114, 190, 126]], NO_ROOM);
    expect([shapes.map((shape) => shape.bounds), holds(shapes, 100, 110), apart.map((shape) => shape.bounds)]).toEqual([[[10, 100, 90, 126], [110, 100, 190, 126]], false, [[10, 100, 90, 112], [110, 114, 190, 126]]]);
  });

  it('is a shape for each piece an older highlight keeps where a newer one took its middle lines', () => {
    const kept = highlightShapes([[10, 100, 200, 112], [10, 114, 200, 126], [10, 156, 200, 168], [10, 170, 200, 182]], NO_ROOM);
    expect(kept.map((shape) => shape.bounds)).toEqual([[10, 100, 200, 126], [10, 156, 200, 182]]);
  });

  it('takes its radius from its lowest line where lines differ in height', () => {
    const [shape] = highlightShapes([[10, 100, 200, 110], [10, 112, 200, 130]], NO_ROOM);
    expect([shape?.corners.map((corner) => corner.radius), areaHolds(shape, [[10, 100, 200, 130]])]).toEqual([[2.75, 2.75, 2.75, 2.75], true]);
  });

  it('merges boxes of one line that touch or overlap, and splits lines that overlap halfway', () => {
    const [shape, ...more] = highlightShapes([[10, 100, 120, 112], [100, 100, 200, 112], [10, 111, 200, 124]], NO_ROOM);
    expect([more.length, corners(shape), areaHolds(shape, [[10, 100, 200, 124]])]).toEqual([0, ['10 100 +', '200 100 +', '200 124 +', '10 124 +'], true]);
  });

  it('turns in at the right where right-to-left text starts mid-line, as its boxes lie', () => {
    const [shape] = highlightShapes([[10, 100, 120, 112], [10, 114, 200, 126]], NO_ROOM);
    expect(corners(shape)).toEqual(['10 100 +', '120 100 +', '120 113 -', '200 113 +', '200 126 +', '10 126 +']);
  });

  it('keeps a rounded box of its own for a line of turned text', () => {
    const shapes = highlightShapes([[10, 100, 22, 200], [40, 100, 200, 112]], NO_ROOM);
    expect(shapes.map((shape) => [shape.bounds, shape.corners.map((corner) => corner.radius)])).toEqual([[[10, 100, 22, 200], [3, 3, 3, 3]], [[40, 100, 200, 112], [3, 3, 3, 3]]]);
  });

  it('checks only nearby highlights on a page of 60 of 10 lines each, scales linearly, and reuses unchanged shapes', () => {
    // Six columns of small print, `rows` highlights in each, one under another, each of ten lines, its last short.
    const countedPage = (rows: number): { highlights: Highlight[]; reads: () => number } => {
      let reads = 0;
      const highlights = Array.from({ length: 6 * rows }, (_, at): Highlight => {
        const [left, top] = [20 + (at % 6) * 98, 20 + Math.floor(at / 6) * 76];
        const rects: Rect[] = Array.from({ length: 10 }, (__, line): Rect => [left, top + line * 7.5, line === 9 ? left + 40 : left + 90, top + line * 7.5 + 7]);
        return {
          id: `h${at}`,
          page: 0,
          text: '',
          color: 'yellow',
          createdAt: at,
          get rects(): readonly Rect[] {
            reads += 1;
            return rects;
          },
        };
      });
      return { highlights, reads: () => reads };
    };
    const small = countedPage(10);
    const first = pageHighlightShapes(small.highlights);
    const smallReads = small.reads();
    expect(first).toHaveLength(60);
    expect(first.every((drawn) => drawn.shapes.length === 1 && drawn.shapes[0]?.corners.length === 6)).toBe(true);
    // Each highlight reads its own boxes for reach and shape plus at most its eight surrounding neighbours (3 + 8 = 11),
    // never all 59 others on the page.
    expect(smallReads).toBeLessThan(60 * 11);

    const large = countedPage(40);
    pageHighlightShapes(large.highlights);
    expect(large.reads()).toBeLessThan(240 * 11);

    const again = pageHighlightShapes(small.highlights);
    expect(again.every((drawn, at) => drawn.shapes === first[at]?.shapes)).toBe(true);
  });
});
