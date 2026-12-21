import type { Rect } from '../geometry/rect';
import { decideHyphen, lineEndBreak } from '../normalise/hyphenRule';
import type { BookLine, LineSpan } from './detectTypes';

/**
 * Two text columns inside one region (a card may set its lede, stat lines and traits in two
 * columns the page layout reads as one, so every line holds a piece of each). The right column is
 * found by its edge: spans that start at one x after a gutter, in several lines, with at least one
 * line that starts there on its own. Lines are cut at that edge and read left column first, band by
 * band between lines that cross the edge (the card's name). A region with more than one such edge
 * is a table and stays as it is.
 */

/** A gap of this many ems between two spans of a line is a gutter, not a word space. */
const GUTTER_EM = 0.8;
/** Span starts within this many points are one edge. */
const EDGE_PT = 1.5;
/** An edge needs this many lines cut by it. */
const EDGE_MIN_CUTS = 3;
/** The edge lies inside this middle share of the region's width. */
const EDGE_MIDDLE = 0.25;

export function visible(span: LineSpan): boolean {
  return !span.symbol && span.text.trim().length > 0;
}

/** The first span after a gutter: the index of the first span after it, or -1. */
function gutterAt(line: BookLine): number {
  const spans = line.spans;
  for (let i = 1; i < spans.length; i++) {
    const span = spans[i];
    const before = spans.slice(0, i).filter(visible).at(-1);
    if (span && before && visible(span) && span.bbox[0] - before.bbox[2] >= GUTTER_EM * Math.min(span.size, before.size)) return i;
  }
  return -1;
}

/** The first span set at the edge, after spans that end before it: where the line is cut, or -1. */
function cutAt(line: BookLine, edge: number): number {
  const spans = line.spans;
  for (let i = 1; i < spans.length; i++) {
    const span = spans[i];
    const before = spans.slice(0, i).filter(visible).at(-1);
    if (span && before && visible(span) && Math.abs(span.bbox[0] - edge) <= EDGE_PT && before.bbox[2] <= span.bbox[0]) return i;
  }
  return -1;
}

/** The right column's edge in a region's lines, or null. */
export function columnEdge(lines: readonly BookLine[], region: Rect): number | null {
  const starts: number[] = [];
  for (const line of lines) {
    const at = gutterAt(line);
    const span = line.spans[at];
    if (span) starts.push(span.bbox[0]);
  }
  const clusters: { x: number; count: number }[] = [];
  for (const x of starts.sort((a, b) => a - b)) {
    const last = clusters[clusters.length - 1];
    if (last && x - last.x <= EDGE_PT) last.count++;
    else clusters.push({ x, count: 1 });
  }
  const edges = clusters.filter((cluster) => cluster.count >= EDGE_MIN_CUTS);
  const [edge] = edges;
  if (edges.length !== 1 || !edge) return null;
  const width = region[2] - region[0];
  if (edge.x < region[0] + EDGE_MIDDLE * width || edge.x > region[2] - EDGE_MIDDLE * width) return null;
  const alone = lines.some((line) => Math.abs(line.bbox[0] - edge.x) <= EDGE_PT);
  return alone ? edge.x : null;
}

function partOf(line: BookLine, spans: readonly LineSpan[], side: 'left' | 'right', join: (spans: readonly LineSpan[]) => string): BookLine {
  const box: Rect = [
    Math.min(...spans.map((span) => span.bbox[0])), Math.min(...spans.map((span) => span.bbox[1])),
    Math.max(...spans.map((span) => span.bbox[2])), Math.max(...spans.map((span) => span.bbox[3])),
  ];
  const shown = spans.find((span) => !span.symbol && span.text.trim().length > 1) ?? spans.find((span) => !span.symbol) ?? spans[0];
  const longest = spans.reduce<LineSpan | undefined>((best, span) => (!best || span.text.length > best.text.length ? span : best), undefined);
  return {
    ...line,
    id: side === 'left' ? line.id : `${line.id}:r`,
    column: side === 'left' ? line.column : line.column + 0.5,
    cardColumn: side,
    bbox: box,
    text: join(spans),
    spans,
    look: shown?.look ?? '',
    size: longest?.size ?? 0,
    bullet: side === 'left' ? line.bullet : Boolean(spans[0]?.symbol),
    endHyphen: side === 'right' ? line.endHyphen : null,
  };
}

/** Line-end hyphens of one column's lines, decided as the page decides them inside a block. */
export function withHyphens(lines: BookLine[]): BookLine[] {
  return lines.map((line, index) => {
    const next = lines[index + 1];
    if (line.endHyphen !== null || !next) return line;
    const broken = lineEndBreak(line.text, next.text);
    return broken ? { ...line, endHyphen: decideHyphen(broken, new Map()) } : line;
  });
}

/** A region's lines with its two columns read one after the other (unchanged without an edge). */
export function splitColumns(lines: readonly BookLine[], region: Rect, join: (spans: readonly LineSpan[]) => string): BookLine[] {
  const edge = columnEdge(lines, region);
  if (edge === null) return [...lines];
  const out: BookLine[] = [];
  let left: BookLine[] = [];
  let right: BookLine[] = [];
  const flush = (): void => {
    out.push(...withHyphens(left), ...withHyphens(right));
    left = [];
    right = [];
  };
  for (const line of lines) {
    const cut = cutAt(line, edge);
    if (Math.abs(line.bbox[0] - edge) <= EDGE_PT || line.bbox[0] > edge) right.push({ ...line, column: line.column + 0.5, id: `${line.id}:r`, cardColumn: 'right' });
    else if (cut > 0) {
      left.push(partOf(line, line.spans.slice(0, cut), 'left', join));
      right.push(partOf(line, line.spans.slice(cut), 'right', join));
    } else if (line.bbox[2] < edge) left.push({ ...line, cardColumn: 'left' });
    else {
      flush();
      out.push(line);
    }
  }
  flush();
  return out;
}
