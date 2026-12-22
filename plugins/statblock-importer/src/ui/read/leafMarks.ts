import { bookmarkRibbon, RIBBON_SHADOW, ribbonSide, type BookmarkRibbonGeometry } from '../../read/bookmarkRibbon';
import { croppedPageSize, NO_CROP, type CropInsets } from '../../read/pageCrop';
import { pageHighlightShapes, type DrawnHighlight } from '../../read/pageHighlightShapes';
import type { PageTone, ReaderRecord } from '../../read/readerTypes';
import type { Paging } from '../../read/spreads';
import { paintBookmarkRibbon } from './paintBookmarkRibbon';
import { highlightColours, paintHighlights, type HighlightColours } from './paintHighlights';
import type { PageSize } from './placed';

/**
 * A page's marks (highlights and bookmark ribbon) painted into the pictures of it a turning leaf shows: its faces'
 * strips and the page lying under it are pictures of the page's render, not the page, so they carry no marks of their own.
 */

/** A page's highlights (in full-page points) and optional bookmark ribbon (in visible cropped-page points), plus raw page width. */
export interface PageMarks {
  readonly drawn: readonly DrawnHighlight[];
  readonly ribbon: BookmarkRibbonGeometry | null;
  readonly width: number;
}

/** What a turn asks of the reader: a page's marks as they are now, or null where it has none. */
export type MarksOf = (page: number) => PageMarks | null;

/** Pixel offset of the visible cropped region inside the full rendered page bitmap. */
export interface CropOffset {
  readonly x: number;
  readonly y: number;
}

const ZERO_OFFSET: CropOffset = { x: 0, y: 0 };

/** The highlights and bookmark ribbon on `page` from `record`, the page `size` page points, laid out by `paging`; null where it has neither. */
export function pageMarks(
  record: Pick<ReaderRecord, 'highlights' | 'bookmarks'>,
  page: number,
  size: PageSize,
  paging: Paging,
  crop: CropInsets = NO_CROP,
): PageMarks | null {
  const on = record.highlights.filter((highlight) => highlight.page === page);
  const visible = croppedPageSize(size, crop);
  const ribbon = record.bookmarks?.includes(page) ? bookmarkRibbon(visible, ribbonSide(paging, page)) : null;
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
 * Paints `marks` into `canvas`, a picture of the columns of its visible (possibly cropped) page from `from` pixels of
 * a render `pixelsPerPoint` pixels to the page point, as many as the canvas is wide: highlights are offset by `cropOffset`
 * (full-page coordinates) while the bookmark ribbon anchors to the visible cropped page's outer top edge.
 */
export function paintMarks(
  canvas: HTMLCanvasElement,
  marks: PageMarks,
  colours: HighlightColours | (() => HighlightColours),
  from: number,
  pixelsPerPoint: number,
  cropOffset: CropOffset = ZERO_OFFSET,
  tone: PageTone = 'paper',
): void {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context || pixelsPerPoint <= 0) return;
  const fullLeft = (from + cropOffset.x) / pixelsPerPoint;
  const fullRight = (from + cropOffset.x + canvas.width) / pixelsPerPoint;
  const drawn = marks.drawn.flatMap((highlight) => {
    const shapes = highlight.shapes.filter(({ bounds }) => bounds[2] >= fullLeft && bounds[0] <= fullRight);
    return shapes.length > 0 ? [{ ...highlight, shapes }] : [];
  });
  const visLeft = from / pixelsPerPoint;
  const visRight = (from + canvas.width) / pixelsPerPoint;
  const hasRibbon = marks.ribbon !== null && marks.ribbon.bounds[2] + RIBBON_SHADOW.reach >= visLeft && marks.ribbon.bounds[0] - RIBBON_SHADOW.reach <= visRight;
  if (drawn.length === 0 && !hasRibbon) return;
  if (drawn.length > 0) {
    const resolved = typeof colours === 'function' ? colours() : colours;
    context.save();
    context.translate(-from - cropOffset.x, -cropOffset.y);
    paintHighlights(context, drawn, pixelsPerPoint, resolved, tone);
    context.restore();
  }
  if (hasRibbon && marks.ribbon) {
    context.save();
    context.translate(-from, 0);
    paintBookmarkRibbon(context, marks.ribbon, pixelsPerPoint);
    context.restore();
  }
}
