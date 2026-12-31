import { rectArea, type Rect } from '../geometry/rect';
import type { PageAnalysis, TextSpan } from '../pipeline/analysisTypes';
import { lookOf } from '../normalise/styleTable';
import type { PageContent } from '../source/pdfTypes';
import type { BookLine, BookPage, LineSpan } from './detectTypes';
import { splitColumns } from './cardColumns';
import { splitSideBySide } from './sideBySide';
import { dropControls, spanText } from './textNorm';

/**
 * The book as one stream of lines in reading order, as detection reads it (spikes-reading §2,
 * rule 2): small caps joined to their capital, symbol-font text marked as bullets, control codes
 * dropped, a copy drawn over a line at the same place (shadowed text) left out.
 */

/** Images covering more of the page than this are backgrounds; smaller than `MIN_ART` are ornaments. */
const MAX_ART = 0.6;
const MIN_ART = 0.004;
/** A smaller capital set right after a capital of the same face (SRD "S" + "TR"). */
const SMALL_CAPS_MIN = 0.55;
const JOIN_GAP_EM = 0.15;
/** Copies of a span within this many points are one span drawn twice (shadowed ledes). */
const DUPLICATE_PT = 3;
const SYMBOL_FONT = /dingbat|symbol|wingding|zapf|medulla/i;
export const BULLET_START = /^[\u2022\u25cf\u25aa\u25a0\u00b7\u2219\u25e6\u2023*\u00bb]\s*/;

export function artBoxesOf(content: Pick<PageContent, 'images' | 'width' | 'height'>): Rect[] {
  const page = Math.max(1, content.width * content.height);
  return content.images.map((image) => image.bbox).filter((box) => rectArea(box) / page <= MAX_ART && rectArea(box) / page >= MIN_ART);
}

function lineSpan(span: TextSpan): LineSpan {
  const flags = span.style.slice(span.style.lastIndexOf('|') + 1);
  return {
    id: span.id,
    raw: [span.id],
    text: spanText(span.text),
    bbox: span.bbox,
    look: lookOf(span.style),
    face: span.style.split('|')[0] ?? '',
    size: span.size,
    color: span.color,
    bold: flags.includes('b'),
    italic: flags.includes('i'),
    symbol: SYMBOL_FONT.test(span.family),
  };
}

function isLetter(char: string | undefined): boolean {
  return char !== undefined && /\p{L}/u.test(char);
}

/** Joins small capitals to the capital before them and drops copies drawn over a span. */
export function tidySpans(spans: readonly LineSpan[]): LineSpan[] {
  const out: LineSpan[] = [];
  for (const span of spans) {
    if (!span.text.trim()) {
      const previous = out[out.length - 1];
      if (previous && !previous.text.endsWith(' ')) out[out.length - 1] = { ...previous, text: `${previous.text} `, raw: [...previous.raw, ...span.raw] };
      continue;
    }
    if (out.some((kept) => kept.text === span.text && Math.abs(kept.bbox[0] - span.bbox[0]) <= DUPLICATE_PT && Math.abs(kept.bbox[1] - span.bbox[1]) <= DUPLICATE_PT)) continue;
    const previous = out[out.length - 1];
    if (previous && previous.face === span.face && span.size < previous.size && span.size >= SMALL_CAPS_MIN * previous.size
      && Math.abs(span.bbox[0] - previous.bbox[2]) < JOIN_GAP_EM * previous.size && isLetter(previous.text.at(-1)) && isLetter(span.text[0])) {
      out[out.length - 1] = { ...previous, text: previous.text + span.text, raw: [...previous.raw, ...span.raw], bbox: [previous.bbox[0], Math.min(previous.bbox[1], span.bbox[1]), span.bbox[2], Math.max(previous.bbox[3], span.bbox[3])] };
      continue;
    }
    out.push(span);
  }
  return out;
}

/** The line's text from its spans: a space where their ink is apart and neither brings one. */
export function joinSpans(spans: readonly LineSpan[]): string {
  let text = '';
  let previous: LineSpan | null = null;
  for (const span of spans) {
    if (span.symbol) continue;
    if (previous && !/\s$/.test(text) && !/^\s/.test(span.text) && span.bbox[0] - previous.bbox[2] > JOIN_GAP_EM * Math.min(previous.size, span.size)) text += ' ';
    text += span.text;
    previous = span;
  }
  return dropControls(text).replace(/\s+/g, ' ').trim();
}

function centreIn(bbox: Rect, boxes: readonly Rect[]): boolean {
  const x = (bbox[0] + bbox[2]) / 2;
  const y = (bbox[1] + bbox[3]) / 2;
  return boxes.some((box) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]);
}

function pageLines(page: BookPage, start: number): BookLine[] {
  const analysis: PageAnalysis = page.analysis;
  const out: BookLine[] = [];
  analysis.regions.forEach((region, regionIndex) => {
    const own: BookLine[] = [];
    for (const blockIndex of region.blocks) {
      for (const lineIndex of analysis.blocks[blockIndex]?.lines ?? []) {
        const line = analysis.lines[lineIndex];
        if (!line) continue;
        const spans = tidySpans(line.spans.flatMap((index) => {
          const span = analysis.spans[index];
          return span ? [lineSpan(span)] : [];
        }));
        const text = joinSpans(spans);
        if (!text) continue;
        if ([...out, ...own].some((kept) => kept.text === text && Math.abs(kept.bbox[1] - line.bbox[1]) <= DUPLICATE_PT && Math.abs(kept.bbox[0] - line.bbox[0]) <= DUPLICATE_PT)) continue;
        const visible = spans.find((span) => !span.symbol && span.text.trim().length > 1) ?? spans.find((span) => !span.symbol) ?? spans[0];
        const longest = spans.reduce<LineSpan | undefined>((best, span) => (!best || span.text.length > best.text.length ? span : best), undefined);
        own.push({
          index: 0,
          id: line.id,
          page: analysis.page,
          region: regionIndex,
          column: region.column,
          container: region.container,
          block: blockIndex,
          bbox: line.bbox,
          regionBox: region.bbox,
          text,
          spans,
          look: visible?.look ?? '',
          size: longest?.size ?? 0,
          bullet: Boolean(spans[0]?.symbol) || BULLET_START.test(text),
          onArt: region.container === null && centreIn(line.bbox, page.art),
          endHyphen: line.endHyphen,
        });
      }
    }
    for (const line of splitSideBySide(splitColumns(own, region.bbox, joinSpans), joinSpans)) out.push({ ...line, index: start + out.length });
  });
  return out;
}

export function lineStream(pages: readonly BookPage[]): BookLine[] {
  const lines: BookLine[] = [];
  for (const page of pages) lines.push(...pageLines(page, lines.length));
  return lines;
}
