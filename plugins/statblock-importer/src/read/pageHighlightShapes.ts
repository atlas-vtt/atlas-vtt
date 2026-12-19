import type { Rect } from '../geometry/rect';
import { highlightShapes, shapesHold, type HighlightShape } from './highlightShape';
import type { Highlight, HighlightColor } from './readerTypes';

/** A highlight as it is drawn: its shapes in page points, in its colour. */
export interface DrawnHighlight {
  readonly id: string;
  readonly color: HighlightColor;
  readonly shapes: readonly HighlightShape[];
}

/** Shapes by the boxes they were built from: a highlight keeps its boxes, so its shapes are built once, whatever the zoom or the page shown. */
const built = new WeakMap<readonly Rect[], readonly HighlightShape[]>();

/** The shapes boxes (page points) are drawn as: a highlight's, a place lit, a stretch found; built once for the same boxes. */
export function shapesOf(rects: readonly Rect[]): readonly HighlightShape[] {
  let shapes = built.get(rects);
  if (!shapes) {
    shapes = highlightShapes(rects);
    built.set(rects, shapes);
  }
  return shapes;
}

/**
 * A page's highlights as the shapes they are drawn as, in page points, from data alone: what the page draws over itself,
 * and what a picture of the page (a turning leaf's face) can paint into its own pixels.
 */
export function pageHighlightShapes(highlights: readonly Highlight[]): DrawnHighlight[] {
  return highlights.map((highlight) => ({ id: highlight.id, color: highlight.color, shapes: shapesOf(highlight.rects) }));
}

/** Whether a press at `point` (page points) lies on the highlight's shapes. */
export function highlightHolds(highlight: Highlight, point: { readonly x: number; readonly y: number }): boolean {
  return shapesHold(shapesOf(highlight.rects), point);
}
