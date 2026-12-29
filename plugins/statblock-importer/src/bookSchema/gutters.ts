import type { Row, Word } from './frameWords';
import { betweenHeadings, evenCells, pairsAbreast, type Side, type Sides } from './gridSides';
import { cellsIn, cellsOf, cellText, columnGap, labelLike, recurringKey, valueLike, type Recurring } from './rowCells';

/** The free strip down a frame that parts two columns of text, or a column of labels from their values. */

export interface Gutter {
  readonly x0: number;
  readonly x1: number;
  /** The first and the last row it runs through. */
  readonly from: number;
  readonly to: number;
  /** How far the lines on its left could run. */
  readonly edge: number;
  /** What stands left of it are the labels of what stands right of it. */
  readonly labelled: boolean;
}

/** A gap of this width stands alone; a narrower one needs a second row that leaves it free. */
const WIDE_EM = 2.2;
/** A row may reach into the gutter a little and still leave it free. */
const NEARLY = 0.85;

/** The widest free space of a row that lies in the strip, the margins beside its text only where nothing inside is as wide. */
function freeIn(row: Row, x0: number, x1: number, least: number): { from: number; to: number; inside: boolean } {
  let best = { from: -Infinity, to: -Infinity, width: -Infinity };
  [undefined, ...row.words].forEach((word, index) => {
    const [from, to] = [word?.x1 ?? -Infinity, row.words[index]?.x0 ?? Infinity];
    const free = Math.min(to, x1) - Math.max(from, x0);
    const margin = word === undefined || index === row.words.length;
    const width = margin && free >= NEARLY * least ? NEARLY * least : free;
    if (width > best.width) best = { from, to, width };
  });
  return { from: Math.max(x0, best.from), to: Math.min(x1, best.to), inside: best.from > -Infinity && best.to < Infinity };
}

interface Strip { x0: number; x1: number; from: number; to: number; readonly both: number; readonly wrapped: number }

/** The strip between two cells of a row, followed down and up through every row that leaves it free. */
function stripAt(rows: readonly Row[], at: number, left: Word, right: Word): Strip {
  const least = columnGap(left, right);
  const part = rows[at]?.part;
  let [x0, x1, from, to, both, wrapped, last] = [left.x1, right.x0, at, at, 1, 0, at];
  const takes = (index: number): boolean => {
    const row = rows[index];
    if (!row || row.part !== part) return false;
    const free = freeIn(row, x0, x1, least);
    if (free.to - free.from < NEARLY * least) return false;
    [x0, x1] = [free.from, free.to];
    if (free.inside) {
      both++;
      last = Math.max(last, index);
    } else wrapped++;
    return true;
  };
  while (takes(to + 1)) to++;
  while (takes(from - 1)) from--;
  // Lines on the left alone, over a line that runs across, belong to what follows both columns.
  const lastRight = rows.slice(0, to + 1).findLastIndex((row) => row.words.some((word) => word.x0 >= x1 - 1));
  if (rows[to + 1]?.part === part) to = Math.max(last, lastRight);
  while (from < at && rows[from - 1] && (rows[from]?.x1 ?? 0) <= x0 + 1) from++;
  while (from < at && evenCells(rows[from], x0, x1)) from++;
  while (to > at && evenCells(rows[to], x0, x1)) to--;
  return { x0, x1, from, to, both, wrapped };
}

const lastCell = (words: Side): Side => cellsIn(words).at(-1) ?? [];
const firstCell = (words: Side): Side => cellsIn(words)[0] ?? [];
const closes = (word: Word | undefined): boolean => word?.text.endsWith(':') === true;

/** "AC   18" over "PD   16": the right side answers the left. */
function answers([left, right]: Sides): boolean {
  const label = lastCell(left);
  const [name, value] = [label.at(-1), firstCell(right)[0]];
  if (name && closes(name) && (value?.bold !== name.bold || value.color !== name.color || value.face !== name.face || valueLike(right))) return true;
  return valueLike(right) && right.length <= 2 && label.length <= 8 && !/\d/.test(cellText(label).replace(/\([^)]*\)/g, ''));
}

/** Three short names or more in one print, flush under each other, beside words that are flush too: labels, whether other statblocks confirm them or not. */
function namesBeside(rows: readonly Sides[]): boolean {
  const look = (word: Word | undefined): string => (word ? `${word.face}|${word.bold}|${word.color}` : '');
  const flush = (side: 0 | 1): boolean => {
    const starts = rows.map((row) => row[side][0]?.x0 ?? 0);
    return Math.max(...starts) - Math.min(...starts) < 3;
  };
  const names = rows.every(([left]) => labelLike(left) && /^\p{Lu}/u.test(cellText(left)) && look(left[0]) === look(rows[0]?.[0][0]));
  return rows.length >= 3 && names && !rows.every(([, right]) => labelLike(right) && right.length === 1) && flush(0) && flush(1);
}

/** What the two sides of a strip are to each other. `line`: label and value on one line, or a table's row, to be read across. */
function relationOf(sides: readonly Sides[], known: Recurring): 'line' | 'labels' | 'columns' {
  const paired = sides.filter(([left, right]) => left.length > 0 && right.length > 0);
  const alone = sides.filter(([left]) => left.length === 0).length;
  if (pairsAbreast(sides) || (paired.length === 1 && pairsAbreast([...paired, ...paired]))) return 'line';
  const most = (count: number): boolean => count >= 0.75 * paired.length;
  if (most(paired.filter(answers).length) && alone <= paired.length) return 'line';
  // "Move:   15 feet": labels that close with a colon are answered by whatever stands beside them.
  if (most(paired.filter(([left]) => closes(left.at(-1))).length) && alone <= 2 * paired.length) return 'line';
  // "Loot   2d6 crowns": the left side holds nothing but what other statblocks print there too.
  const single = paired.filter(([, right]) => cellsIn(right).length > 1).length < 0.5 * paired.length;
  const names = most(paired.filter(([left]) => known.cells.has(recurringKey(left))).length) || namesBeside(paired);
  if (paired.length >= 2 && single && alone <= 2 * paired.length && names) return 'labels';
  // A row of a table: every line has both sides, and the right one is a word or two with no label of its own.
  const cells = paired.every(([left, right]) => firstCell(right).length <= 2 && !cellText([...lastCell(left), ...firstCell(right)]).includes(':'));
  return paired.length === sides.length && cells ? 'line' : 'columns';
}

const sidesOf = (row: Row, x0: number, x1: number): Sides => [row.words.filter((word) => word.x0 < x0 + 1), row.words.filter((word) => word.x0 >= x1 - 1)];

function gutterBetween(rows: readonly Row[], at: number, left: Word, right: Word, known: Recurring): Gutter | null {
  const { both, wrapped, ...found } = stripAt(rows, at, left, right);
  if (evenCells(rows[at], found.x0, found.x1) && found.to > found.from) return null;
  const all = rows.slice(found.from, found.to + 1).map((row): Sides => sidesOf(row, found.x0, found.x1));
  const part = betweenHeadings(all, at - found.from);
  const strip = { ...found, from: found.from + part.from, to: found.from + part.to };
  const wide = strip.x1 - strip.x0 >= columnGap(left, right, WIDE_EM);
  if (both < 2 && !(wide && wrapped > 0)) return null;
  const sides = all.slice(part.from, part.to + 1);
  const relation = relationOf(sides, known);
  if (relation === 'line') return null;
  const edge = Math.min(...sides.flatMap(([, words]) => words.map((word) => word.x0))) - columnGap(left, right);
  return { ...strip, edge, labelled: relation === 'labels' };
}

/** The gutter most rows leave free, with words on both sides of it in at least two of them; none where the two sides are read across. */
export function gutterOf(rows: readonly Row[], known: Recurring): Gutter | null {
  let best: Gutter | null = null;
  for (const [at, row] of rows.entries()) {
    const cells = cellsOf(row);
    for (const [index, cell] of cells.slice(1).entries()) {
      const [left, right] = [cells[index]?.at(-1), cell[0]];
      const found = left && right ? gutterBetween(rows, at, left, right, known) : null;
      if (!found) continue;
      const [longer, wider] = best ? [found.to - found.from - (best.to - best.from), found.x1 - found.x0 - (best.x1 - best.x0)] : [1, 0];
      if (longer > 0 || (longer === 0 && wider > 0)) best = found;
    }
  }
  return best;
}
