import { describe, expect, it } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { highlightShapes, shapesHold } from '../../src/read/highlightShape';
import { pageHighlightShapes } from '../../src/read/pageHighlightShapes';
import type { Highlight } from '../../src/read/readerTypes';
import { ROOM } from '../../src/read/shapeRoom';

/** A highlight of `rects` on page 3, made at `at`. */
const marked = (id: string, at: number, rects: readonly Rect[]): Highlight => ({ id, page: 3, rects, text: id, color: 'yellow', createdAt: at });
const boundsOf = (highlights: readonly Highlight[]): Rect[][] => pageHighlightShapes(highlights).map((drawn) => drawn.shapes.map((shape) => shape.bounds));

/**
 * Whether no point of the page, every tenth of a point over `region`, lies in two of the highlights' shapes. The points
 * stand off the whole and half points, where two shapes that meet share an edge that each holds.
 */
function apart(highlights: readonly Highlight[], [x0, y0, x1, y1]: Rect): boolean {
  const drawn = pageHighlightShapes(highlights).flatMap((each) => each.shapes);
  for (let i = 0; x0 + i / 10 <= x1; i++) {
    for (let j = 0; y0 + j / 10 <= y1; j++) {
      const point = { x: x0 + i / 10 + 0.037, y: y0 + j / 10 + 0.037 };
      if (drawn.filter((shape) => shapesHold([shape], point)).length > 1) return false;
    }
  }
  return true;
}

describe('the room around a highlight\'s text', () => {
  it('is a quarter of a line beside the text and an eighth above and below it', () => {
    const [shape] = highlightShapes([[10, 100, 200, 112]]);
    expect([ROOM, shape?.bounds]).toEqual([{ side: 0.25, end: 0.125 }, [7, 98.5, 203, 113.5]]);
  });

  it('moves a step out with the line it ends, so the letters there have the same room', () => {
    const [shape] = highlightShapes([[10, 100, 200, 112], [10, 114, 200, 126], [10, 128, 90, 140]]);
    expect(shape?.corners.filter((corner) => !corner.convex).map((corner) => corner.at)).toEqual([[93, 127]]);
  });

  it('meets a highlight beside it halfway, and one touching it where they touch, never overlapping it', () => {
    const touching = boundsOf([marked('a', 1, [[10, 100, 100, 112]]), marked('b', 2, [[100, 100, 200, 112]])]);
    const gap = boundsOf([marked('a', 1, [[10, 100, 100, 112]]), marked('b', 2, [[104, 100, 200, 112]])]);
    expect([touching.map((shapes) => [shapes[0]?.[0], shapes[0]?.[2]]), gap.map((shapes) => [shapes[0]?.[0], shapes[0]?.[2]])]).toEqual([[[7, 100], [100, 203]], [[7, 102], [102, 203]]]);
  });

  it('meets a highlight on the next line halfway between them', () => {
    const lines = boundsOf([marked('a', 1, [[10, 100, 200, 112]]), marked('b', 2, [[10, 114, 200, 126]])]);
    expect(lines.map((shapes) => [shapes[0]?.[1], shapes[0]?.[3]])).toEqual([[98.5, 113], [113, 127.5]]);
  });

  it('leaves the pieces an older highlight keeps around a newer one, and the newer one, apart', () => {
    const older = marked('older', 1, [[10, 100, 80, 112], [120, 100, 200, 112], [10, 114, 200, 126]]);
    const newer = marked('newer', 2, [[80, 100, 120, 112]]);
    expect(apart([older, newer], [0, 95, 210, 130])).toBe(true);
  });
});
