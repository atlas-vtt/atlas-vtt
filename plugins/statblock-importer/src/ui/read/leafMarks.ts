import { pageHighlightShapes, type DrawnHighlight } from '../../read/pageHighlightShapes';
import type { Highlight } from '../../read/readerTypes';
import { highlightColours, paintHighlights, type HighlightColours } from './paintHighlights';

/**
 * A page's highlights painted into the pictures of it a turning leaf shows: its faces' strips and the page lying under
 * it are pictures of the page's render, not the page, so they carry no highlight of their own.
 */

/** A page's highlights as a picture of it paints them, and the page's width in page points. */
export interface PageMarks {
  readonly drawn: readonly DrawnHighlight[];
  readonly width: number;
}

/** What a turn asks of the reader: a page's highlights as they are now, or null where it has none. */
export type MarksOf = (page: number) => PageMarks | null;

/** The highlights on `page` among `highlights`, the page `width` page points wide; null where it has none. */
export function pageMarks(highlights: readonly Highlight[], page: number, width: number): PageMarks | null {
  const on = highlights.filter((highlight) => highlight.page === page);
  return on.length > 0 ? { drawn: pageHighlightShapes(on), width } : null;
}

/** The colours are the stylesheet's own and the same in every theme: read once per window, as reading them asks for its style. */
const read = new WeakMap<Document, HighlightColours>();

export function marksColours(element: Element): HighlightColours {
  const doc = element.ownerDocument;
  let colours = read.get(doc);
  if (!colours) {
    colours = highlightColours(element);
    if (Object.values(colours).every((colour) => colour !== 'transparent')) read.set(doc, colours);
  }
  return colours;
}

/**
 * Paints `marks` into `canvas`, a picture of the columns of its page from `from` pixels of a render `pixelsPerPoint`
 * pixels to the page point, as many as the canvas is wide: only the shapes that reach into them.
 */
export function paintMarks(canvas: HTMLCanvasElement, marks: PageMarks, colours: HighlightColours, from: number, pixelsPerPoint: number): void {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context || pixelsPerPoint <= 0) return;
  const [left, right] = [from / pixelsPerPoint, (from + canvas.width) / pixelsPerPoint];
  const drawn = marks.drawn.flatMap((highlight) => {
    const shapes = highlight.shapes.filter(({ bounds }) => bounds[2] >= left && bounds[0] <= right);
    return shapes.length > 0 ? [{ ...highlight, shapes }] : [];
  });
  if (drawn.length === 0) return;
  context.save();
  context.translate(-from, 0);
  paintHighlights(context, drawn, pixelsPerPoint, colours);
  context.restore();
}
