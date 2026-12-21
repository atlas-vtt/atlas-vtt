import type { Document, Font, Link, PDFPage, Page, Point, Quad, Rect as MupdfRect, StructuredText } from 'mupdf';
import { destinationTop } from '../read/readerGeometry';
import type { LinkTarget, Matrix, ReaderLine, ReaderLink, ReaderPage } from '../read/readerTypes';
import type { RawOutlineItem } from './docInfo';
import { LAYER_STEXT_OPTIONS } from './mupdfLayer';
import { toRect } from './mupdfText';
import { shrinkOversizedRuns, type SizedLine } from './oversizedRuns';

/**
 * What the book's reader draws over a page, read with MuPDF: the page's text line by line with a box per character
 * (from the same structured text as the search's text layer, so both hold the same characters), its links resolved to
 * a page and height or a web address, and the page's matrix from PDF user space. Outline entries get their height too.
 */

/** The web addresses a link may open; any other (a script, a file of the computer) is no link of the reader's. */
const OPENABLE = /^(?:https?|mailto):/i;

/** Ratio of quad perpendicular extent to font size above which an embedded font's FontBBox is treated as oversized. */
const MAX_QUAD_TO_SIZE = 1.6;
/** Standard typographic ascender and descender shares of font size used when clamping an oversized FontBBox quad. */
const CLAMP_ASCENT = 0.95;
const CLAMP_DESCENT = 0.3;

/** The box around a line's characters. */
function boxAround(boxes: readonly number[]): [number, number, number, number] {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (let at = 0; at < boxes.length; at += 4) {
    x0 = Math.min(x0, boxes[at] ?? x0);
    y0 = Math.min(y0, boxes[at + 1] ?? y0);
    x1 = Math.max(x1, boxes[at + 2] ?? x1);
    y1 = Math.max(y1, boxes[at + 3] ?? y1);
  }
  return [x0, y0, x1, y1];
}

interface WalkedLine extends SizedLine {
  readonly box: MupdfRect;
  readonly dir: readonly [number, number];
  text: string;
  sizes: number[];
  baselines: number[];
  clamped: boolean;
}

export function walkReaderLines(stext: StructuredText): ReaderLine[] {
  const walked: WalkedLine[] = [];
  let open: WalkedLine | null = null;
  stext.walk({
    beginLine(bbox: MupdfRect, _wmode: number, direction: Point): void {
      const dir = [direction[0], direction[1]] as const;
      open = { box: bbox, dir, horizontal: Math.abs(dir[1]) < 0.01 && Math.abs(dir[0]) > 0.99, text: '', boxes: [], sizes: [], baselines: [], clamped: false };
    },
    onChar(char: string, origin: Point, font: Font, size: number, quad: Quad): void {
      // MuPDF keeps a wrapper of the font for every character; it is given back at once.
      font.destroy();
      if (!open) return;
      open.text += char;
      const x0 = Math.min(quad[0], quad[2], quad[4], quad[6]);
      let y0 = Math.min(quad[1], quad[3], quad[5], quad[7]);
      const x1 = Math.max(quad[0], quad[2], quad[4], quad[6]);
      let y1 = Math.max(quad[1], quad[3], quad[5], quad[7]);
      if (open.horizontal && size > 0 && y1 - y0 > size * MAX_QUAD_TO_SIZE) {
        y0 = origin[1] - size * CLAMP_ASCENT;
        y1 = origin[1] + size * CLAMP_DESCENT;
        open.clamped = true;
      }
      open.boxes.push(x0, y0, x1, y1);
      open.sizes.push(size);
      open.baselines.push(origin[1]);
    },
    endLine(): void {
      const line = open;
      open = null;
      if (line && line.text.length > 0) walked.push(line);
    },
  });
  const shrunk = shrinkOversizedRuns(walked);
  const lines: ReaderLine[] = [];
  let first = 0;
  walked.forEach((line, at) => {
    lines.push({ text: line.text, first, boxes: line.boxes, box: line.clamped || shrunk[at] ? boxAround(line.boxes) : toRect(line.box), dir: line.dir });
    first += line.text.length;
  });
  return lines;
}

function targetOf(doc: Document, link: Link, pageCount: number): LinkTarget | null {
  const uri = link.getURI();
  if (link.isExternal()) return OPENABLE.test(uri) ? { kind: 'url', url: uri } : null;
  const destination = doc.resolveLinkDestination(uri);
  return destination.page >= 0 && destination.page < pageCount ? { kind: 'page', page: destination.page, top: destinationTop(destination) } : null;
}

function pageLinks(doc: Document, page: Page | PDFPage, pageCount: number): ReaderLink[] {
  const links: ReaderLink[] = [];
  for (const link of page.getLinks()) {
    try {
      const target = targetOf(doc, link, pageCount);
      if (target) links.push({ rect: toRect(link.getBounds()), target });
    } catch {
      // A link MuPDF cannot resolve is left out; the rest of the page's links stay.
    } finally {
      link.destroy();
    }
  }
  return links;
}

/** `toPage`: the page's matrix from PDF user space, `null` for a page of no PDF. */
export function readerPage(doc: Document, page: Page | PDFPage, toPage: Matrix | null, extractText = true): ReaderPage {
  let lines: ReaderLine[] = [];
  if (extractText) {
    const stext = page.toStructuredText(LAYER_STEXT_OPTIONS);
    try {
      lines = walkReaderLines(stext);
    } finally {
      stext.destroy();
    }
  }
  return { lines, links: pageLinks(doc, page, doc.countPages()), toPage };
}

interface MupdfOutlineItem {
  readonly title: string | undefined;
  readonly uri: string | undefined;
  readonly page?: number;
  readonly down?: MupdfOutlineItem[];
}

/** The outline as MuPDF reads it, each entry with the height its destination names on its page. */
export function outlineWithTops(doc: Document, items: readonly MupdfOutlineItem[] | null): RawOutlineItem[] | null {
  if (!items) return null;
  return items.map((item) => {
    let top: number | null = null;
    try {
      if (item.uri && item.page !== undefined) top = destinationTop(doc.resolveLinkDestination(item.uri));
    } catch {
      top = null;
    }
    return { title: item.title, page: item.page, top, down: outlineWithTops(doc, item.down ?? null) ?? undefined };
  });
}
