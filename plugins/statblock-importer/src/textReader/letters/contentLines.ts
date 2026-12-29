import { unionAll, type Rect } from '../../geometry/rect';
import type { LayerLine, LineWord } from '../../scan/scanTypes';
import type { PageContent, RawSpan } from '../../source/pdfTypes';

/**
 * The lines of words of a page read by its glyphs, as a page's own text layer gives them (`mupdfLayer.ts`). A letterless
 * font has no spaces MuPDF knows, so it hands such a line in pieces: those that follow each other on one baseline are one.
 */

/** Letters further apart than this (em) are of two words, runs further apart of two lines. */
const WORD_GAP = 0.13;
const LINE_GAP = 1.5;

const follows = (last: RawSpan, next: RawSpan): boolean => last.origin[1] === next.origin[1] && next.bbox[0] - last.bbox[2] < LINE_GAP * next.size && next.bbox[0] > last.bbox[0];

function wordsOf(content: PageContent, spans: readonly RawSpan[], [, y0, , y1]: Rect): LineWord[] {
  const words: LineWord[] = [];
  // Whether the last word may go on: no space was drawn since.
  let open = false;
  for (const span of spans) for (let index = 0; index < span.text.length; index++) {
    const char = span.text[index] ?? '';
    const [x0 = 0, top = 0, x1 = 0, , , bottom = 0] = content.quads.subarray((span.charStart + index) * 8);
    if (/\s/.test(char)) {
      open = false;
      continue;
    }
    const last = open ? words.at(-1) : undefined;
    if (last && x0 - last.x1 < WORD_GAP * span.size) words[words.length - 1] = { ...last, text: last.text + char, x1, top: Math.min(last.top, top), bottom: Math.max(last.bottom, bottom) };
    else words.push({ text: char, x0, x1, y0, y1, top, bottom });
    open = true;
  }
  return words;
}

export function contentLines(content: PageContent): LayerLine[] {
  const lines: RawSpan[][] = [];
  for (const span of content.spans.filter(({ text }) => text !== '')) {
    const last = lines.at(-1)?.at(-1);
    if (last && follows(last, span)) lines.at(-1)?.push(span);
    else lines.push([span]);
  }
  return lines.flatMap((spans): LayerLine[] => {
    const box = unionAll(spans.map((span) => span.bbox));
    const words = box ? wordsOf(content, spans, box) : [];
    return box && words.length > 0 ? [{ text: words.map((word) => word.text).join(' '), x0: box[0], y0: box[1], x1: box[2], y1: box[3], words }] : [];
  });
}
