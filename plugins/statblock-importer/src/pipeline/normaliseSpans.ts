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

export function normaliseSpans(content: PageContent, context: BookContext): TextSpan[] {
  const table = remapTable(context.glyphs);
  const captions = new Set(context.captionFonts);
  const gids = new Map(content.unmapped.map((glyph) => [`${glyph.span}:${glyph.index}`, glyph.gid]));
  return content.spans.map((span, index) => {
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
  });
}
