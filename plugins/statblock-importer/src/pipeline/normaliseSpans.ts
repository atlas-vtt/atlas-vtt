import { BASELINE_TOLERANCE } from '../layout/lines';
import { remapChars, remapTable } from '../normalise/glyphRemap';
import { isOffPage } from '../normalise/pageNoise';
import { keptChars } from '../normalise/spanJoin';
import { styleKey, styleTraits } from '../normalise/styleTable';
import type { PageContent } from '../source/pdfTypes';
import type { BookContext, SpanId, TextSpan } from './analysisTypes';

/**
 * Turns a page's raw spans into text spans: ligature splits closed, glyphs remapped by the book's
 * rules (the rest marked), styles keyed, and noise known from the page alone (invisible, off the
 * page) flagged. Repeating lines are flagged later, once lines exist (`analysePage.ts`).
 */

export function spanId(page: number, index: number): SpanId {
  return `p${page}:s${index}`;
}

/** The index on its page of the raw span `id` names. */
export function spanIndex(id: SpanId): number {
  return Number(id.slice(id.indexOf(':s') + 2));
}

/** A blank span this close (share of its size) after a span on its line is the word space after it. */
const NEXT_TO_EM = 0.3;

/**
 * A word space set in a font of its own, between a bold and an italic word, is a span of its own. No line is made of blank
 * spans, and on a tight line the gap alone does not tell two words, so the span before it takes the space.
 */
function withLoneSpaces(spans: readonly TextSpan[]): TextSpan[] {
  return spans.map((span, index) => {
    const next = spans[index + 1];
    if (!next || next.text === '' || next.text.trim() !== '' || !/\S$/.test(span.text)) return span;
    const beside = Math.abs(next.bbox[0] - span.bbox[2]) <= NEXT_TO_EM * span.size && Math.abs(next.baseline - span.baseline) <= BASELINE_TOLERANCE * span.size;
    return beside ? { ...span, text: `${span.text} ` } : span;
  });
}

export function normaliseSpans(content: PageContent, context: BookContext): TextSpan[] {
  const table = remapTable(context.glyphs);
  const captions = new Set(context.captionFonts);
  const gids = new Map(content.unmapped.map((glyph) => [`${glyph.span}:${glyph.index}`, glyph.gid]));
  return withLoneSpaces(content.spans.map((span, index) => {
    const font = content.fonts[span.font] ?? { name: '', family: '', bold: false, italic: false, mono: false, serif: false };
    const kept = keptChars(span.text, content.quads, span.charStart, span.size);
    const { text, marks } = remapChars(span.text, kept, font.name, table, (char) => gids.get(`${index}:${char}`));
    const style = styleKey(styleTraits(font, span.size, span.color, text));
    const noise = span.invisible ? 'invisible' : isOffPage(span.bbox, content.width, content.height) ? 'off-page' : null;
    return {
      id: spanId(content.index, index),
      text,
      bbox: span.bbox,
      style,
      family: font.family,
      size: span.size,
      color: span.color,
      noise,
      role: captions.has(font.family) ? 'caption' : null,
      glyphs: marks,
      baseline: span.origin[1],
    };
  }));
}
