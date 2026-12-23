import { withHyphens } from '../../detect/cardColumns';
import type { BookLine, LineSpan } from '../../detect/detectTypes';
import { lineOfSpans } from './spanLines';

/**
 * A record that sets its content in columns side by side inside its frame (a column of tags beside
 * the attacks, a box of defences at the right), which the page reads as lines running across all of
 * them. Within one page of the record its spans are set in rows by height; a column starts where
 * pieces of three rows or more begin at one x after a gutter. Between rows that run across a
 * column's start, each column is read on its own, so a label meets the value set beside it and not
 * the next column's text. Rows of a table also stand in columns, but every row fills the first one:
 * columns are counted from the first column start the page set a line of running text at on its
 * own (a wrapped line of a column further right), so a table left of it stays whole, and a band is
 * read in columns only where such a line stands in it. Elsewhere, and where the page already set
 * each column on lines of its own, the lines stay as they were.
 */

/** A gap of this many ems between two spans of a row is a gutter, not a word space. */
const GUTTER_EM = 1.5;
/** A piece starting within this many points of a column's start lies in that column. */
const EDGE_PT = 2;
/** Pieces starting within this many ems of a column's first start are indented in that column. */
const INDENT_EM = 2;
/** A column start needs this many rows with a piece beginning there. */
const EDGE_MIN_ROWS = 3;
/** Columns whose first rows lie within this many row heights start together and are read left to right. */
const SAME_START_ROWS = 2;
/** A line of running text is at least this many ems wide. */
const WRAPPED_EM = 12;

interface Piece {
  readonly spans: readonly LineSpan[];
  readonly x0: number;
  readonly x1: number;
}

interface Row {
  readonly lines: BookLine[];
  readonly spans: LineSpan[];
  top: number;
  bottom: number;
}

function middle(line: BookLine): number {
  return (line.bbox[1] + line.bbox[3]) / 2;
}

function overlapsAcross(spans: readonly LineSpan[], line: BookLine): boolean {
  return line.spans.some((span) => spans.some((other) => span.bbox[0] < other.bbox[2] - 1 && other.bbox[0] < span.bbox[2] - 1));
}

/** One page segment's lines set in rows, top to bottom: lines whose middles lie within half the smaller height, beside each other, are one row. */
function rowsOf(lines: readonly BookLine[]): Row[] {
  const rows: Row[] = [];
  for (const line of lines) {
    const height = line.bbox[3] - line.bbox[1];
    const row = rows.find((each) => Math.abs((each.top + each.bottom) / 2 - middle(line)) <= Math.min(height, each.bottom - each.top) / 2 && !overlapsAcross(each.spans, line));
    if (row) {
      row.lines.push(line);
      row.spans.push(...line.spans);
      row.top = Math.min(row.top, line.bbox[1]);
      row.bottom = Math.max(row.bottom, line.bbox[3]);
    } else rows.push({ lines: [line], spans: [...line.spans], top: line.bbox[1], bottom: line.bbox[3] });
  }
  for (const row of rows) row.spans.sort((a, b) => a.bbox[0] - b.bbox[0]);
  return rows.sort((a, b) => a.top - b.top);
}

/** A row's spans, left to right, cut at their gutters. */
function piecesOf(spans: readonly LineSpan[]): Piece[] {
  const groups: LineSpan[][] = [];
  let last: LineSpan | null = null;
  for (const span of spans) {
    const current = groups[groups.length - 1];
    // A bullet mark opens the piece after a gutter like any other ink.
    const inked = span.text.trim().length > 0;
    if (!current || (last !== null && inked && span.bbox[0] - last.bbox[2] >= GUTTER_EM * Math.min(span.size, last.size))) groups.push([span]);
    else current.push(span);
    if (inked) last = span;
  }
  return groups.map((spans) => ({ spans, x0: Math.min(...spans.map((span) => span.bbox[0])), x1: Math.max(...spans.map((span) => span.bbox[2])) }));
}

/** A piece as wide as running text: a wrapped line, never a table cell carried onto a line of its own. */
function wrapped(piece: Piece): boolean {
  return piece.x1 - piece.x0 >= WRAPPED_EM * sizeOf(piece);
}

/** The one piece of a line of running text the page set alone; null for any other line. */
function runningLine(line: BookLine): Piece | null {
  const own = piecesOf(line.spans);
  return own.length === 1 && own[0] && wrapped(own[0]) ? own[0] : null;
}

function sizeOf(piece: Piece): number {
  return Math.max(...piece.spans.map((span) => span.size));
}

interface ColumnStart {
  readonly x: number;
  /** The page set a line of running text in this column on its own. */
  readonly lone: boolean;
}

/**
 * Where columns after the first start: where pieces of `EDGE_MIN_ROWS` rows begin, after a gutter
 * or as a line of running text the page set alone, with an indent of up to `INDENT_EM` (a hanging
 * line under an entry's first) in the same column. A gutter after pieces that mostly end in a colon
 * parts labels from their values, no columns.
 */
function columnStarts(pieces: readonly (readonly Piece[])[], lines: readonly BookLine[]): ColumnStart[] {
  const alone = lines.flatMap((line) => {
    const piece = runningLine(line);
    return piece ? [{ piece, label: false, lone: true }] : [];
  });
  const starts = [
    ...pieces.flatMap((row) => row.slice(1).map((piece, at) => ({ piece, label: /:\s*$/.test(row[at]?.spans.map((span) => span.text).join('') ?? ''), lone: false }))),
    ...alone,
  ].sort((a, b) => a.piece.x0 - b.piece.x0);
  const clusters: { x: number; cuts: number; labels: number; lone: number }[] = [];
  for (const { piece, label, lone } of starts) {
    const last = clusters[clusters.length - 1];
    const own = last && piece.x0 - last.x <= INDENT_EM * sizeOf(piece) ? last : { x: piece.x0, cuts: 0, labels: 0, lone: 0 };
    if (own !== last) clusters.push(own);
    if (lone) own.lone++;
    else own.cuts++;
    if (label) own.labels++;
  }
  return clusters.filter((cluster) => cluster.cuts > 0 && cluster.cuts + cluster.lone >= EDGE_MIN_ROWS && cluster.labels * 2 <= cluster.cuts).map((cluster) => ({ x: cluster.x, lone: cluster.lone > 0 }));
}

function columnOf(piece: Piece, starts: readonly number[]): number {
  return starts.filter((x) => piece.x0 >= x - EDGE_PT).length;
}

function crosses(pieces: readonly Piece[], starts: readonly number[]): boolean {
  return pieces.some((piece) => starts.some((x) => piece.x0 < x - EDGE_PT && piece.x1 > x + EDGE_PT));
}

interface Band {
  readonly rows: Row[];
  readonly pieces: Piece[][];
}

/**
 * The order a band's columns are read in: by the row each starts on, a column that starts rows
 * above the others first (the column a box or sidebar is set beside), left to right among columns
 * starting within `SAME_START_ROWS` rows of each other.
 */
function readingOrder(band: Band, starts: readonly number[]): number[] {
  const tops = new Map<number, number>();
  band.pieces.forEach((pieces, at) => {
    for (const piece of pieces) {
      const column = columnOf(piece, starts);
      if (!tops.has(column)) tops.set(column, band.rows[at]?.top ?? 0);
    }
  });
  const height = Math.max(...band.rows.map((row) => row.bottom - row.top));
  const byTop = [...tops].sort((a, b) => a[1] - b[1]);
  const order: number[] = [];
  while (byTop.length) {
    const top = byTop[0]?.[1] ?? 0;
    const group = byTop.filter(([, at]) => at - top <= SAME_START_ROWS * height);
    order.push(...group.map(([column]) => column).sort((a, b) => a - b));
    byTop.splice(0, group.length);
  }
  return order;
}

/** A band's rows read column by column; `null` where the page set no line of running text past its first column alone. */
function bandColumns(band: Band, starts: readonly number[]): BookLine[] | null {
  if (!band.rows.some((row) => row.lines.some((line) => {
    const piece = runningLine(line);
    return piece !== null && columnOf(piece, starts) > 0;
  }))) return null;
  const used = new Set(band.pieces.flatMap((pieces) => pieces.map((piece) => columnOf(piece, starts))));
  if (used.size < 2) return null;
  const base = Math.min(...band.rows.flatMap((row) => row.lines.map((line) => line.column)));
  const out: BookLine[] = [];
  for (const column of readingOrder(band, starts)) {
    const own = band.rows.flatMap((row, at) => {
      const spans = (band.pieces[at] ?? []).filter((piece) => columnOf(piece, starts) === column).flatMap((piece) => piece.spans);
      const first = Math.min(...row.lines.map((line) => line.index));
      return spans.length ? [lineOfSpans(row.lines, spans, { index: first + column / (starts.length + 1), id: `${row.lines[0]?.id ?? ''}:k${column}`, column: base + (column + 1) / (starts.length + 2) })] : [];
    });
    out.push(...withHyphens(own));
  }
  return out;
}

/** One page segment of a record, its bands read in columns where they stand in columns. */
function segmentColumns(lines: readonly BookLine[]): BookLine[] {
  const rows = rowsOf(lines);
  const pieces = rows.map((row) => piecesOf(row.spans));
  const found = columnStarts(pieces, lines);
  // Gutters left of the first column holding a line of running text of its own are a table's inside.
  const first = found.findIndex((start) => start.lone);
  if (first < 0) return [...lines];
  const starts = found.slice(first).map((start) => start.x);
  // Where the page already set each column's text on lines of its own, its reading stands.
  if (!lines.some((line) => new Set(piecesOf(line.spans).map((piece) => columnOf(piece, starts))).size > 1)) return [...lines];
  const bands: Band[] = [];
  const kept: (Band | Row)[] = [];
  rows.forEach((row, at) => {
    const own = pieces[at] ?? [];
    if (crosses(own, starts)) {
      kept.push(row);
      return;
    }
    const band = kept[kept.length - 1];
    if (band && 'pieces' in band) {
      band.rows.push(row);
      band.pieces.push(own);
    } else {
      const fresh: Band = { rows: [row], pieces: [own] };
      bands.push(fresh);
      kept.push(fresh);
    }
  });
  const read = new Map(bands.map((band) => [band, bandColumns(band, starts)]));
  if ([...read.values()].every((columns) => columns === null)) return [...lines];
  return kept.flatMap((part) => {
    const columns = 'pieces' in part ? read.get(part) : undefined;
    if (columns) return columns;
    const own = 'pieces' in part ? part.rows.flatMap((row) => row.lines) : part.lines;
    return [...own].sort((a, b) => a.index - b.index);
  });
}

/** Runs of a record's lines on one page in one flow: a line set wholly above the run's top (the next column of the page) starts a new run. */
function segmentsOf(lines: readonly BookLine[]): BookLine[][] {
  const segments: BookLine[][] = [];
  let top = Infinity;
  for (const line of lines) {
    const current = segments[segments.length - 1];
    const previous = current?.[current.length - 1];
    if (!current || !previous || previous.page !== line.page || line.bbox[3] <= top) {
      segments.push([line]);
      top = line.bbox[1];
    } else {
      current.push(line);
      top = Math.min(top, line.bbox[1]);
    }
  }
  return segments;
}

/** A record's lines with every band it sets in columns side by side read column by column. */
export function recordColumns(lines: readonly BookLine[]): BookLine[] {
  return segmentsOf(lines).flatMap(segmentColumns);
}
