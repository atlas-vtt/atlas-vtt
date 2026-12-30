import { rectHeight, rectWidth, unionRect, type Rect } from '../../geometry/rect';
import { BASELINE_TOLERANCE, joinSpanTexts, type LineSpan } from '../../layout/lines';
import type { PageContent, RawSpan } from '../../source/pdfTypes';

export interface PrintedLine {
  readonly text: string;
  readonly rect: Rect;
  readonly size: number;
  readonly font: string;
}

export interface FigurePage {
  readonly width: number;
  readonly height: number;
  readonly lines: readonly PrintedLine[];
  readonly pictures: readonly Rect[];
  readonly scanned?: boolean;
}

function lineOf(row: readonly LineSpan[], page: PageContent): PrintedLine {
  let rect = row[0]!.bbox;
  let largest = row[0]!;
  for (const part of row) {
    rect = unionRect(rect, part.bbox);
    if (part.size > largest.size) largest = part;
  }
  const font = page.fonts[page.spans[largest.index]!.font]!.family;
  return { text: joinSpanTexts(row), rect, size: largest.size, font };
}

/** A change of size can be the second letter of a small-cap word. A gap wider than a word space can be the next column. */
function across(row: LineSpan[], page: PageContent, lines: PrintedLine[]): void {
  row.sort((a, b) => a.bbox[0] - b.bbox[0]);
  let parts: LineSpan[] = [];
  for (const part of row) {
    const last = parts.at(-1);
    // Duplicate print for shadows and faux bold.
    if (last && last.text === part.text && part.bbox[0] - last.bbox[0] < last.size * 0.15) continue;
    if (last && part.bbox[0] - last.bbox[2] > Math.min(part.size, last.size)) {
      lines.push(lineOf(parts, page));
      parts = [];
    }
    parts.push(part);
  }
  if (parts.length) lines.push(lineOf(parts, page));
}

function upright(span: RawSpan, page: PageContent): boolean {
  const [x, y] = span.origin;
  return x >= 0 && x < page.width && y > 0 && y <= page.height && span.size > 0 && !!span.text.trim()
    && rectWidth(span.bbox) > 0 && rectHeight(span.bbox) < span.size * 2;
}

/** Preserve the hidden text layer of a scan, but never mix it with the visible print of a typeset page. */
export function figurePrint(page: PageContent): FigurePage {
  const hidden = page.spans.filter((span) => span.invisible).length > page.spans.length / 2;
  const spans: LineSpan[] = [];
  page.spans.forEach((span, index) => {
    if (span.invisible !== hidden || !upright(span, page)) return;
    spans.push({ index, text: span.text, bbox: span.bbox, size: span.size, baseline: span.origin[1] });
  });
  spans.sort((a, b) => a.baseline - b.baseline);
  const lines: PrintedLine[] = [];
  let row: LineSpan[] = [];
  for (const span of spans) {
    const first = row[0];
    if (first && span.baseline - first.baseline > BASELINE_TOLERANCE * Math.min(first.size, span.size)) {
      across(row, page, lines);
      row = [];
    }
    row.push(span);
  }
  if (row.length) across(row, page, lines);
  return { width: page.width, height: page.height, lines, scanned: hidden, pictures: page.images.filter((image) => !image.isStencil).map((image) => image.bbox) };
}
