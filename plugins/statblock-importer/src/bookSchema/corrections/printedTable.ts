import { rowOf, type Row, type Word } from '../frameWords';
import { lookOf } from '../printedLines';
import { GAP_EM } from '../rowCells';

/**
 * The lines of a stretch the user wants as printed, cut where they share columns: such lines are a table, with the names
 * over its numbers and its empty cells kept; every other line stays the line it is. Told by where the words stand and by
 * whether they are numbers, never by what they say. Pure.
 */

/** Cells of a table row, one per column, each the words in it. */
export type TableRow = readonly (readonly Word[])[];

export type Piece = { readonly kind: 'line'; readonly words: readonly Word[] } | { readonly kind: 'table'; readonly named: boolean; readonly rows: readonly TableRow[] };

/** A space as wide as this all the way down parts two columns (em). */
const RIVER_EM = 0.5;
/** Lines of one cell stand this much closer to each other than to the next one. */
const CLOSER = 0.75;
/** Two lines overlapping by this share of the lower one's height stand at one height. */
const BESIDE = 0.8;
/** What Atlas draws as one table. */
const MOST_COLUMNS = 12;

type Span = readonly [from: number, to: number];

const height = (word: Word): number => word.y1 - word.y0;
/** The letters stand lower than their line's top and higher than its foot. */
const inkTop = (words: readonly Word[]): number => Math.min(...words.map((word) => word.y0 + 0.22 * height(word)));
const inkFoot = (words: readonly Word[]): number => Math.max(...words.map((word) => word.y1 - 0.2 * height(word)));

const isNumber = (words: readonly Word[]): boolean => /^[(+\-\u2212\u2013]*\s?(\d|[dDwW]\d)|^[\u2013\u2014-]$/u.test(words.map((word) => word.text).join(' '));

/** The spaces between the words of a line that are too wide for one text. */
function gapsOf(words: readonly Word[]): Span[] {
  return words.slice(1).flatMap((word, at): Span[] => {
    const before = words[at];
    return before && word.x0 - before.x1 > GAP_EM * Math.min(word.size, before.size) ? [[before.x1, word.x0]] : [];
  });
}

/** What is left of `rivers` where these words stand in them, each at least `least` wide. */
function flowing(rivers: readonly Span[], words: readonly Word[], least: number): Span[] {
  return rivers.flatMap(([from, to]): Span[] => {
    const middle = (from + to) / 2;
    if (words.some((word) => word.x0 < middle && word.x1 > middle)) {
      // One that stands in the middle leaves a space at each of its sides: it is a column of its own.
      const [left, right] = [Math.min(...words.filter((word) => word.x1 > from && word.x0 < to).map((word) => word.x0)), Math.max(...words.filter((word) => word.x1 > from && word.x0 < to).map((word) => word.x1))];
      const sides: Span[] = [[from, left], [right, to]];
      return sides.filter(([a, b]) => b - a >= least);
    }
    const own: Span = [Math.max(from, ...words.filter((word) => word.x1 <= middle).map((word) => word.x1)), Math.min(to, ...words.filter((word) => word.x0 >= middle).map((word) => word.x0))];
    return own[1] - own[0] >= least ? [own] : [];
  });
}

interface Lines { readonly rows: readonly Row[]; readonly rivers: readonly Span[] }

/** `table` with one more line, where it stands in the same columns; `null` where it does not. */
function withLine({ rows, rivers }: Lines, row: Row): Lines | null {
  const last = rows.at(-1);
  if (!last || last.part !== row.part || last.words[0]?.page !== row.words[0]?.page || row.y0 < last.y0) return null;
  const smallest = Math.min(...[...rows, row].flatMap(({ words }) => words.map((word) => word.size)));
  const left = flowing(rivers, row.words, RIVER_EM * smallest);
  const own = gapsOf(row.words).length;
  const fits = own === 0 ? left.length === rivers.length : left.length >= Math.min(rivers.length, own);
  return fits && left.length > 0 ? { rows: [...rows, row], rivers: left } : null;
}

const cellsIn = (words: readonly Word[], rivers: readonly Span[]): Word[][] => [...rivers.map(([, to]) => to), Infinity].map((right, at) => words.filter((word) => word.x0 < right && word.x0 >= (rivers[at - 1]?.[1] ?? -Infinity)));

const filled = (row: TableRow): number => row.filter((cell) => cell.length > 0).length;

/** The space from the lowest letters over each cell of `line` to its own; the least of them. */
function gapTo(line: TableRow, over: readonly TableRow[]): number {
  return Math.min(...line.flatMap((cell, at) => {
    const above = over.flatMap((row) => row[at] ?? []);
    return cell.length > 0 && above.length > 0 ? [inkTop(cell) - inkFoot(above)] : [];
  }));
}

/** The printed lines as rows: a line of words set closer to the one over it than to the next is in its cells, as is one that goes on with a sentence. */
function rowsOf(lines: readonly TableRow[]): TableRow[] {
  const rows: TableRow[][] = [];
  let widest = 0;
  lines.forEach((line, at) => {
    const [last, next] = [rows.at(-1), lines[at + 1]];
    if (!last) {
      rows.push([line]);
      return;
    }
    const words = line.filter((cell) => cell.length > 0);
    const gap = gapTo(line, last);
    const before = next ? CLOSER * gapTo(next, [...last, line]) : 1.1 * widest;
    const isUnder = line.every((cell, column) => cell.length === 0 || last.some((row) => (row[column] ?? []).length > 0));
    const goesOn = (line[0] ?? []).length === 0 && words.every(([word]) => /^\p{Ll}/u.test(word?.text ?? ''));
    if (isUnder && !words.some(isNumber) && (gap < before || goesOn)) {
      last.push(line);
      widest = Math.max(widest, gap);
    } else rows.push([line]);
  });
  return rows.map((own) => (own[0] ?? []).map((_, column) => own.flatMap((line) => line[column] ?? [])));
}

function piecesOf({ rows: lines, rivers }: Lines): Piece[] {
  const plain = (own: readonly Row[]): Piece[] => own.map(({ words }) => ({ kind: 'line', words }));
  const set = lines.map((row) => cellsIn(row.words, rivers));
  // A line over the first names that stands in one column alone is the table's title.
  const from = set.findIndex((line) => filled(line) > 1 || line.some(isNumber));
  const rows = rowsOf(set.slice(Math.max(0, from)));
  if (rivers.length >= MOST_COLUMNS || rows.filter((row) => filled(row) > 1).length < 2) return plain(lines);
  return [...plain(lines.slice(0, Math.max(0, from))), { kind: 'table', named: isNamed(rows), rows }];
}

/** The first row names the columns: no row under it holds names of its own, and every number stands under the name of its column and no other. */
function isNamed([first = [], ...rest]: readonly TableRow[]): boolean {
  const look = lookOf(first.flat()[0] as Word);
  const isNames = (row: TableRow): boolean => !row.flat().some((word) => /\d/.test(word.text)) && (filled(row) > 1 || row.flat().every((word) => lookOf(word) === look));
  // Numbers with a name of their own under each of them have none over them.
  const ownNames = first.filter((_, at) => rest.some((row) => (row[at] ?? []).some((word) => isNumber([word])) && (row[at] ?? []).some((word) => /^\p{L}{3}/u.test(word.text) && word.y0 > ((row[at] ?? [])[0]?.y0 ?? 0)))).length;
  const isUnder = (cell: readonly Word[], at: number): boolean => {
    const [name = [], numbers] = [first[at], cell.filter((word) => isNumber([word]))];
    if (numbers.length === 0 || name.length === 0) return true;
    return gapsOf(numbers).length === 0 && Math.min(...numbers.map((word) => word.x0)) < Math.max(...name.map((word) => word.x1)) && Math.max(...numbers.map((word) => word.x1)) > Math.min(...name.map((word) => word.x0));
  };
  return !first.some(isNumber) && rest.some((row) => row.some(isNumber)) && ownNames < 2 && !rest.some(isNames) && rest.every((row) => row.every(isUnder));
}

/** Lines that stand at one height, beside each other, as one: a label set on its side may be a line of its own. */
export function levelRows(rows: readonly Row[]): Row[] {
  const out: Row[] = [];
  for (const row of rows) {
    const last = out.at(-1);
    const shared = last ? Math.min(last.y1, row.y1) - Math.max(last.y0, row.y0) : 0;
    const isBeside = last !== undefined && last.part === row.part && last.words[0]?.page === row.words[0]?.page && shared >= BESIDE * Math.min(last.y1 - last.y0, row.y1 - row.y0)
      && last.words.every((word) => row.words.every((other) => word.x1 <= other.x0 || word.x0 >= other.x1));
    if (last && isBeside) out[out.length - 1] = rowOf(last.part, [...last.words, ...row.words]);
    else out.push(row);
  }
  return out;
}

/** `rows`: the lines of the stretch, from top to bottom. */
export function printedPieces(rows: readonly Row[]): Piece[] {
  const pieces: Piece[] = [];
  let open: Lines | null = null;
  const close = (): void => {
    if (open) pieces.push(...piecesOf(open));
    open = null;
  };
  for (const row of rows) {
    const more: Lines | null = open && withLine(open, row);
    if (more) {
      open = more;
      continue;
    }
    close();
    const rivers = gapsOf(row.words);
    if (rivers.length > 0) open = { rows: [row], rivers };
    else pieces.push({ kind: 'line', words: row.words });
  }
  close();
  return pieces;
}
