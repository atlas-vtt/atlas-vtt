import type { BookLine, LineSpan } from './detectTypes';
import { visible, withHyphens } from './cardColumns';

/**
 * Statblocks set side by side inside one region (an encounter table of short statblocks in
 * columns, two followers beside each other), which the page layout reads as lines running across
 * all of them. The columns start where stat lines (pieces holding a word, then a number) begin at
 * two or more x positions. Between lines that run across a column's start, the lines are cut into
 * the columns and read column by column, but only where every column holds the same two or more
 * labels in the same order and opens in one name style: one statblock per column. Prose or numbers
 * in columns repeat no label sequence and stay as they are.
 */

/** A gap of this many ems between two spans of a line parts its pieces. */
const GUTTER_EM = 0.8;
/** Piece starts within this many ems are one column start (hanging indents, first-line indents). */
const START_EM = 0.5;
/** Labels every column must share for its band to be cut. */
const MIN_SHARED_LABELS = 2;
/** Heads of one name style differ in size by at most this ratio. */
const HEAD_SIZE_RATIO = 1.25;
/** A word, then a number that is no list number ("Lazy 2. Bragging"). */
const LABEL_RUN = /(?:^|\s)(\p{L}[\p{L}'’]+)\s*:?\s+[+−–-]?\d+(?!\d*\.(?:\s|$))/gu;

interface Piece {
  readonly spans: readonly LineSpan[];
  readonly x0: number;
  readonly x1: number;
}

/** A line cut at its gutters. */
function piecesOf(line: BookLine): Piece[] {
  const groups: LineSpan[][] = [];
  let last: LineSpan | null = null;
  for (const span of line.spans) {
    const current = groups[groups.length - 1];
    const apart = last !== null && visible(span) && span.bbox[0] - last.bbox[2] >= GUTTER_EM * Math.min(span.size, last.size);
    if (!current || apart) groups.push([span]);
    else current.push(span);
    if (visible(span)) last = span;
  }
  return groups.map((spans) => ({ spans, x0: Math.min(...spans.map((span) => span.bbox[0])), x1: Math.max(...spans.map((span) => span.bbox[2])) }));
}

/** The labels of a piece in order: each word followed by a number. */
export function pieceLabels(spans: readonly LineSpan[]): string[] {
  const text = spans.map((span) => span.text).join(' ');
  return [...new Set([...text.matchAll(LABEL_RUN)].flatMap((match) => match[1]?.toLowerCase() ?? []))];
}

/** The pieces of a line that open a stat line: a labelled piece after an unlabelled one, or one repeating a label of the stat line before it. */
function statLineStarts(pieces: readonly Piece[]): Piece[] {
  const starts: Piece[] = [];
  let run = new Set<string>();
  for (const piece of pieces) {
    const labels = pieceLabels(piece.spans);
    if (labels.length === 0) run = new Set();
    else if (run.size === 0 || labels.some((label) => run.has(label))) {
      starts.push(piece);
      run = new Set(labels);
    } else labels.forEach((label) => run.add(label));
  }
  return starts;
}

/** Where each column after the first starts (stat line starts, clustered) and how far a start may lie from it. */
function columnStarts(lines: readonly (readonly Piece[])[]): { readonly starts: number[]; readonly tolerance: number } {
  const runs = lines.flatMap(statLineStarts);
  const tolerance = START_EM * Math.max(0, ...runs.flatMap((piece) => piece.spans.map((span) => span.size)));
  const clusters: number[] = [];
  for (const x of runs.map((piece) => piece.x0).sort((a, b) => a - b)) if (clusters.length === 0 || x - (clusters[clusters.length - 1] ?? x) > tolerance) clusters.push(x);
  return { starts: clusters.slice(1), tolerance };
}

function columnOf(piece: Piece, starts: readonly number[], tolerance: number): number {
  return starts.filter((x) => piece.x0 >= x - tolerance).length;
}

/** The labels of every column in the same order, at least `MIN_SHARED_LABELS` of them, else null. */
function sharedLabels(columns: readonly (readonly Piece[])[]): string[] | null {
  const orders = columns.map((pieces) => [...new Set(pieces.flatMap((piece) => pieceLabels(piece.spans)))]);
  const [first, ...rest] = orders;
  if (!first || rest.length === 0) return null;
  const shared = first.filter((label) => rest.every((order) => order.includes(label)));
  const sameOrder = orders.every((order) => order.filter((label) => shared.includes(label)).join('\n') === shared.join('\n'));
  return shared.length >= MIN_SHARED_LABELS && sameOrder ? shared : null;
}

function headOf(piece: Piece | undefined): LineSpan | undefined {
  return piece?.spans.find((span) => visible(span));
}

/** Whether the columns open in one name style: one face, sizes close. */
function oneHeadStyle(columns: readonly (readonly Piece[])[]): boolean {
  const heads = columns.map((pieces) => headOf(pieces[0]));
  const sizes = heads.map((head) => head?.size ?? 0);
  return new Set(heads.map((head) => head?.face)).size === 1 && Math.min(...sizes) * HEAD_SIZE_RATIO >= Math.max(...sizes);
}

function pieceLine(line: BookLine, piece: Piece, column: number, columns: number, last: boolean, join: (spans: readonly LineSpan[]) => string): BookLine {
  const { spans } = piece;
  const longest = spans.reduce<LineSpan | undefined>((best, span) => (!best || span.text.length > best.text.length ? span : best), undefined);
  const shown = spans.find((span) => visible(span) && span.text.trim().length > 1) ?? spans.find((span) => visible(span)) ?? spans[0];
  return {
    ...line,
    id: column === 0 ? line.id : `${line.id}:c${column}`,
    column: line.column + column / columns,
    bbox: [piece.x0, Math.min(...spans.map((span) => span.bbox[1])), piece.x1, Math.max(...spans.map((span) => span.bbox[3]))],
    text: join(spans),
    spans,
    look: shown?.look ?? '',
    size: longest?.size ?? 0,
    bullet: column === 0 && piece.x0 === line.bbox[0] ? line.bullet : Boolean(spans[0]?.symbol),
    endHyphen: last ? line.endHyphen : null,
  };
}

interface Cut {
  readonly line: BookLine;
  readonly pieces: readonly { readonly piece: Piece; readonly column: number }[];
}

/** One band of lines between crossing lines: cut into its columns when each holds one statblock, else as it was. */
function cutBand(band: readonly Cut[], columns: number, join: (spans: readonly LineSpan[]) => string): BookLine[] {
  const byColumn = Array.from({ length: columns }, (_, column) => band.flatMap((cut) => cut.pieces.filter((each) => each.column === column).map((each) => each.piece)));
  if (byColumn.some((pieces) => pieces.length === 0) || !oneHeadStyle(byColumn) || !sharedLabels(byColumn)) return band.map((cut) => cut.line);
  return Array.from({ length: columns }, (_, column) => withHyphens(band.flatMap((cut) => {
    const own = cut.pieces.filter((each) => each.column === column);
    const lastColumn = Math.max(...cut.pieces.map((each) => each.column));
    return own.length === 0 ? [] : [pieceLine(cut.line, { spans: own.flatMap((each) => each.piece.spans), x0: Math.min(...own.map((each) => each.piece.x0)), x1: Math.max(...own.map((each) => each.piece.x1)) }, column, columns, column === lastColumn, join)];
  }))).flat();
}

/** A region's lines with statblocks set side by side read one after another (unchanged where there are none). */
export function splitSideBySide(lines: readonly BookLine[], join: (spans: readonly LineSpan[]) => string): BookLine[] {
  if (lines.some((line) => line.cardColumn !== undefined)) return [...lines];
  const pieces = lines.map(piecesOf);
  const { starts, tolerance } = columnStarts(pieces);
  if (starts.length === 0) return [...lines];
  const out: BookLine[] = [];
  let band: Cut[] = [];
  const flush = (): void => {
    out.push(...cutBand(band, starts.length + 1, join));
    band = [];
  };
  lines.forEach((line, index) => {
    const placed = (pieces[index] ?? []).map((piece) => ({ piece, column: columnOf(piece, starts, tolerance) }));
    const crosses = placed.some(({ piece, column }) => column < starts.length && piece.x1 > (starts[column] ?? Infinity) + tolerance);
    if (!crosses) {
      band.push({ line, pieces: placed });
      return;
    }
    flush();
    out.push(line);
  });
  flush();
  return out;
}
