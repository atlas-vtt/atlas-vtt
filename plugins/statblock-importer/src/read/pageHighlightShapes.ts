import { unionAll, type Rect } from '../geometry/rect';
import { highlightShapes, shapesHold, type HighlightShape } from './highlightShape';
import { ROOM } from './shapeRoom';
import type { Highlight, HighlightColor } from './readerTypes';

/** A highlight as it is drawn: its shapes in page points, in its colour. */
export interface DrawnHighlight {
  readonly id: string;
  readonly color: HighlightColor;
  readonly shapes: readonly HighlightShape[];
}

/** Shapes by the boxes they were built from: a highlight keeps its boxes, so its shapes are built once, whatever the zoom or the page shown. */
const built = new WeakMap<readonly Rect[], readonly HighlightShape[]>();

/** The shapes boxes (page points) are drawn as, with room around their text: a place lit, a stretch found; built once for the same boxes. */
export function shapesOf(rects: readonly Rect[]): readonly HighlightShape[] {
  let shapes = built.get(rects);
  if (!shapes) {
    shapes = highlightShapes(rects);
    built.set(rects, shapes);
  }
  return shapes;
}

/** A highlight's shapes beside the page's other highlights, by its boxes: kept while those others are the same. */
const beside = new WeakMap<readonly Rect[], { readonly others: readonly (readonly Rect[])[]; readonly shapes: readonly HighlightShape[] }>();

function shapesBeside(rects: readonly Rect[], others: readonly (readonly Rect[])[]): readonly HighlightShape[] {
  const known = beside.get(rects);
  if (known && known.others.length === others.length && known.others.every((each, at) => each === others[at])) return known.shapes;
  const shapes = highlightShapes(rects, ROOM, others.flat());
  beside.set(rects, { others, shapes });
  return shapes;
}

/**
 * A page's highlights as the shapes they are drawn as, in page points, from data alone: each with room around its text,
 * meeting and not overlapping the others beside it. What the page draws over itself, what a press is taken by, and
 * what a picture of the page (a turning leaf's face) can paint into its own pixels.
 */
export function pageHighlightShapes(highlights: readonly Highlight[]): DrawnHighlight[] {
  // Each highlight's box, and the room a line of its can take at most: a line's height, more than twice the room.
  const reach = highlights.map((highlight) => {
    const box = unionAll(highlight.rects) ?? [0, 0, 0, 0];
    const tallest = Math.max(0, ...highlight.rects.map((rect) => Math.abs(rect[3] - rect[1])));
    return [box[0] - tallest, box[1] - tallest, box[2] + tallest, box[3] + tallest] as const;
  });
  return highlights.map((highlight, at) => {
    const [x0, y0, x1, y1] = reach[at] ?? [0, 0, 0, 0];
    // Only the highlights whose boxes come within its reach can stop its room.
    const near = highlights.filter((each, other) => {
      const box = reach[other];
      return other !== at && box !== undefined && box[0] <= x1 && box[2] >= x0 && box[1] <= y1 && box[3] >= y0;
    });
    return { id: highlight.id, color: highlight.color, shapes: shapesBeside(highlight.rects, near.map((each) => each.rects)) };
  });
}

/** The highlight a press at `point` (page points) lies on: the last made of those whose shapes hold it; `null` for none. */
export function highlightAt(highlights: readonly Highlight[], point: { readonly x: number; readonly y: number }): Highlight | null {
  const drawn = pageHighlightShapes(highlights);
  for (let at = drawn.length - 1; at >= 0; at--) if (shapesHold(drawn[at]?.shapes ?? [], point)) return highlights[at] ?? null;
  return null;
}
