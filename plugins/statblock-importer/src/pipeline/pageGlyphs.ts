import type { Rect } from '../geometry/rect';
import { remappedPieces, remapTable } from '../normalise/glyphRemap';
import { keptChars } from '../normalise/spanJoin';
import type { PageContent, RawSpan } from '../source/pdfTypes';
import type { BookContext } from './analysisTypes';

/**
 * Where the letters of a page's text stand, as the book's reading took them (`normaliseSpans`): each raw span's
 * glyphs with their boxes, and the text each gave the span. Read for a page at a time, where a step needs to know
 * where a span's letters stand; the laid-out lines keep a box per span only. Pure.
 */

/** A glyph as the reading took it: the text it put in the span ('' where it was dropped, a rule's text where it was remapped), and its box. */
export interface ReadGlyph {
  readonly text: string;
  readonly box: Rect;
  /** Read from the page's picture, and not certain. */
  readonly unsure?: true;
}

/** A raw span: its box, and a glyph per UTF-16 unit of its text; `null` where the book's lines do not read it, or its glyphs and its characters do not pair up. */
export interface SpanGlyphs {
  readonly bbox: Rect;
  readonly glyphs: readonly ReadGlyph[] | null;
}

/** A page's raw spans, by their index on the page (`spanId`). */
export interface PageGlyphs {
  readonly page: number;
  readonly spans: readonly SpanGlyphs[];
}

function quadBox(quads: Float32Array, glyph: number): Rect {
  const at = glyph * 8;
  const xs = [quads[at] ?? 0, quads[at + 2] ?? 0, quads[at + 4] ?? 0, quads[at + 6] ?? 0];
  const ys = [quads[at + 1] ?? 0, quads[at + 3] ?? 0, quads[at + 5] ?? 0, quads[at + 7] ?? 0];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/**
 * The glyph of each UTF-16 unit of `span`'s text, by index in the page's quads; `null` where the span holds neither one glyph a unit
 * nor one a character. MuPDF gives a glyph per character, so a character outside the BMP has one glyph for its two units.
 */
function glyphIndices(span: RawSpan, glyphs: number): number[] | null {
  const units = span.text.length;
  if (glyphs === units) return Array.from({ length: units }, (_, at) => span.charStart + at);
  if (glyphs !== [...span.text].length) return null;
  const out: number[] = [];
  let glyph = span.charStart;
  for (const char of span.text) {
    for (let unit = 0; unit < char.length; unit++) out.push(glyph);
    glyph++;
  }
  return out;
}

/** `read`: the raw spans (by index) the book's lines read; what the book does not read (noise, a copy drawn twice) has no letters. */
export function pageGlyphs(content: PageContent, context: BookContext, read: ReadonlySet<number>): PageGlyphs {
  const table = remapTable(context.glyphs);
  const gids = new Map(content.unmapped.map((glyph) => [`${glyph.span}:${glyph.index}`, glyph.gid]));
  const total = content.quads.length / 8;
  const spans = content.spans.map((span, index): SpanGlyphs => {
    const glyphs = read.has(index) ? glyphIndices(span, (content.spans[index + 1]?.charStart ?? total) - span.charStart) : null;
    if (!glyphs) return { bbox: span.bbox, glyphs: null };
    const kept = keptChars(span.text, content.quads, span.charStart, span.size);
    const pieces = remappedPieces(span.text, kept, content.fonts[span.font]?.name ?? '', table, (char) => gids.get(`${index}:${char}`));
    return { bbox: span.bbox, glyphs: pieces.map((text, at) => ({ text, box: quadBox(content.quads, glyphs[at] ?? 0), ...(content.unsure?.has(glyphs[at] ?? 0) ? { unsure: true } : {}) })) };
  });
  return { page: content.index, spans };
}
