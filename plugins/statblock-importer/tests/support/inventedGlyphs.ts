import type { BookLine } from '../../src/detect/detectTypes';
import type { Rect } from '../../src/geometry/rect';
import type { PageGlyphs, SpanGlyphs } from '../../src/pipeline/pageGlyphs';
import { spanIndex } from '../../src/pipeline/normaliseSpans';

/**
 * The glyphs of a book made of invented lines, which no PDF stands behind: each character of a span takes an equal
 * share of the span's box. The lines are the book's whole page, so that is where their letters stand.
 */
export function inventedGlyphs(lines: readonly BookLine[]): (page: number) => PageGlyphs | null {
  const pages = new Map<number, SpanGlyphs[]>();
  for (const line of lines) {
    const spans = pages.get(line.page) ?? [];
    pages.set(line.page, spans);
    for (const span of line.spans) {
      const chars = [...span.text];
      const width = (span.bbox[2] - span.bbox[0]) / Math.max(1, chars.length);
      const glyphs = chars.flatMap((char, at) => {
        const box: Rect = [span.bbox[0] + at * width, span.bbox[1], span.bbox[0] + (at + 1) * width, span.bbox[3]];
        return char.split('').map((unit) => ({ text: unit, box }));
      });
      spans[spanIndex(span.id)] = { bbox: span.bbox, glyphs };
    }
  }
  return (page) => {
    const spans = pages.get(page);
    return spans ? { page, spans: Array.from(spans, (span) => span ?? { bbox: [0, 0, 0, 0], glyphs: null }) } : null;
  };
}
