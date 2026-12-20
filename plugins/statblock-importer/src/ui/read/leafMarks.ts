import { bookmarkRibbon, RIBBON_SHADOW, ribbonSide, type BookmarkRibbonGeometry } from '../../read/bookmarkRibbon';
import { pageHighlightShapes, type DrawnHighlight } from '../../read/pageHighlightShapes';
import type { ReaderRecord } from '../../read/readerTypes';
import type { PageLayout } from '../../read/spreads';
import { paintBookmarkRibbon } from './paintBookmarkRibbon';
import { highlightColours, paintHighlights, type HighlightColours } from './paintHighlights';
import type { PageSize } from './placed';

/**
 * A page's marks (highlights and bookmark ribbon) painted into the pictures of it a turning leaf shows: its faces'
 * strips and the page lying under it are pictures of the page's render, not the page, so they carry no marks of their own.
 */

/** A page's highlights and optional bookmark ribbon as a picture of it paints them, and the page's width in page points. */
export interface PageMarks {
  readonly drawn: readonly DrawnHighlight[];
  readonly ribbon: BookmarkRibbonGeometry | null;
  readonly width: number;
}

/** What a turn asks of the reader: a page's marks as they are now, or null where it has none. */
export type MarksOf = (page: number) => PageMarks | null;

/** The highlights and bookmark ribbon on `page` from `record`, the page `size` page points; null where it has neither. */
export function pageMarks(
  record: Pick<ReaderRecord, 'highlights' | 'bookmarks'>,
  page: number,
  size: PageSize,
  layout: PageLayout,
): PageMarks | null {
  const on = record.highlights.filter((highlight) => highlight.page === page);
  const ribbon = record.bookmarks?.includes(page) ? bookmarkRibbon(size, ribbonSide(layout, page)) : null;
  return on.length > 0 || ribbon !== null ? { drawn: on.length > 0 ? pageHighlightShapes(on) : [], ribbon, width: size.width } : null;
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
 * pixels to the page point, as many as the canvas is wide: only the shapes and ribbon that reach into them.
 */
export function paintMarks(canvas: HTMLCanvasElement, marks: PageMarks, colours: HighlightColours, from: number, pixelsPerPoint: number): void {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context || pixelsPerPoint <= 0) return;
  const [left, right] = [from / pixelsPerPoint, (from + canvas.width) / pixelsPerPoint];
  const drawn = marks.drawn.flatMap((highlight) => {
    const shapes = highlight.shapes.filter(({ bounds }) => bounds[2] >= left && bounds[0] <= right);
    return shapes.length > 0 ? [{ ...highlight, shapes }] : [];
  });
  const hasRibbon = marks.ribbon !== null && marks.ribbon.bounds[2] + RIBBON_SHADOW.reach >= left && marks.ribbon.bounds[0] - RIBBON_SHADOW.reach <= right;
  if (drawn.length === 0 && !hasRibbon) return;
  context.save();
  context.translate(-from, 0);
  if (drawn.length > 0) paintHighlights(context, drawn, pixelsPerPoint, colours);
  if (hasRibbon && marks.ribbon) paintBookmarkRibbon(context, marks.ribbon, pixelsPerPoint);
  context.restore();
}
