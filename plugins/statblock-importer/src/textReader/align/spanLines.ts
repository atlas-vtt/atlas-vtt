import { joinSpans } from '../../detect/bookPages';
import type { BookLine, LineSpan } from '../../detect/detectTypes';
import type { Rect } from '../../geometry/rect';

/**
 * A record's lines as its reading sees them, rebuilt from spans the page layout set on other lines:
 * a line made of spans taken from `from` (in reading order of x), and a raised or lowered small span
 * (the "th" of "5th", a footnote mark) joined to the line whose height it lies in.
 */

/** A span this much smaller than a line's own text is set raised or lowered, never a line of its own. */
const RAISED_RATIO = 0.8;

function boxOf(spans: readonly LineSpan[]): Rect {
  return [
    Math.min(...spans.map((span) => span.bbox[0])), Math.min(...spans.map((span) => span.bbox[1])),
    Math.max(...spans.map((span) => span.bbox[2])), Math.max(...spans.map((span) => span.bbox[3])),
  ];
}

/** The line `spans` make, with what is not theirs (page, region, ink of the lines around) from the lines they came from; `from[0]` names it. */
export function lineOfSpans(from: readonly BookLine[], spans: readonly LineSpan[], patch: Pick<BookLine, 'index' | 'id' | 'column'>): BookLine {
  const sorted = [...spans].sort((a, b) => a.bbox[0] - b.bbox[0]);
  const base = from.find((line) => line.spans.includes(sorted[0] as LineSpan)) ?? from[0];
  if (!base) throw new Error('a line needs the line its spans came from');
  const last = from.find((line) => line.spans.at(-1) === sorted.at(-1));
  const shown = sorted.find((span) => !span.symbol && span.text.trim().length > 1) ?? sorted.find((span) => !span.symbol) ?? sorted[0];
  const longest = sorted.reduce<LineSpan | undefined>((best, span) => (!best || span.text.length > best.text.length ? span : best), undefined);
  return {
    ...base,
    ...patch,
    bbox: boxOf(sorted),
    text: joinSpans(sorted),
    spans: sorted,
    look: shown?.look ?? '',
    size: longest?.size ?? 0,
    bullet: base.spans[0] === sorted[0] ? base.bullet : Boolean(sorted[0]?.symbol),
    endHyphen: last?.endHyphen ?? null,
  };
}

function centre(box: Rect): number {
  return (box[1] + box[3]) / 2;
}

function apartAcross(a: readonly LineSpan[], b: readonly LineSpan[]): boolean {
  return a.every((one) => b.every((other) => one.bbox[2] <= other.bbox[0] + 1 || other.bbox[2] <= one.bbox[0] + 1));
}

/** Whether `small` is set raised or lowered inside `line`: smaller text whose middle lies within the line's height, beside its spans. */
export function raisedIn(small: BookLine, line: BookLine): boolean {
  const mid = centre(small.bbox);
  return small.page === line.page && small !== line && small.size <= RAISED_RATIO * line.size && mid >= line.bbox[1] && mid <= line.bbox[3]
    && small.bbox[0] >= line.bbox[0] - line.size && small.bbox[2] <= line.bbox[2] + line.size && apartAcross(small.spans, line.spans);
}

/** `lines` with each small line set raised or lowered in the line before or after it joined to that line. */
export function withRaisedSpans(lines: readonly BookLine[]): BookLine[] {
  const out = [...lines];
  for (let at = 0; at < out.length; at++) {
    const small = out[at];
    if (!small) continue;
    const into = [at + 1, at - 1].find((other) => {
      const near = out[other];
      return near !== undefined && raisedIn(small, near);
    });
    const line = into === undefined ? undefined : out[into];
    if (into === undefined || !line) continue;
    out[into] = { ...lineOfSpans([line, small], [...line.spans, ...small.spans], { index: line.index, id: line.id, column: line.column }), endHyphen: line.endHyphen };
    out.splice(at, 1);
    at--;
  }
  return out;
}
