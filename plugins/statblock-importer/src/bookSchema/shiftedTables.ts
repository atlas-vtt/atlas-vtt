import { printedBy } from './corrections/asPrinted';
import { withDrawnSigns, type DrawnOf } from './corrections/drawnSigns';
import { wordsOf } from './corrections/markedWords';
import { namesIn, placingOf } from './claims';
import type { Draft } from './drafts';
import { rowOf, type Row, type Word } from './frameWords';
import { isBeside, isFigure, lookOfCell, PageCells, type PageCell } from './pageCells';
import { keyOf, textOf } from './printedLines';
import type { PrintedPlace } from './schemaTypes';

/**
 * A table whose numbers do not all stand where their labels say was cut wrong somewhere, and which of its cells are right
 * no one can tell. It is written as the page prints it, the same way as a stretch the user marks.
 */

/** Cells of one table stand no further from each other than this (heights of the taller). */
const REACH = 2.5;
const ACROSS = 10;

const height = (cell: PageCell): number => cell.foot - cell.top;

/** Running text the cut took for a cell: it stays the text it is. */
const isText = ({ value: [first, ...rest] }: Draft): boolean => first !== undefined && !isFigure(first) && rest.length >= 8;

/** The drafts of the table a draft was cut from, or of the line of pairs it stands in. */
function tableOf(drafts: readonly Draft[], at: number, cells: PageCells): Draft[] {
  const own = drafts[at];
  const lines = new Set(cells.holding(own ? wordsOf(own) : []).map((cell) => cell.row));
  const isPart = (draft: Draft | undefined): boolean => draft !== undefined && (own?.table !== undefined ? draft.table === own.table && draft.kind !== 'heading' : (draft.kind === 'value' || draft.kind === 'entry') && cells.holding(wordsOf(draft)).every((cell) => lines.has(cell.row) && cell.kind !== 'text'));
  let [from, to] = [at, at];
  while (isPart(drafts[from - 1])) from--;
  // The names of its columns stand over it.
  if (own?.table !== undefined && drafts[from - 1]?.kind === 'heading' && drafts[from - 1]?.table === own.table) from--;
  while (isPart(drafts[to + 1])) to++;
  return drafts.slice(from, to + 1).filter((draft) => draft === own || !isText(draft));
}

/** A name printed twice in one table tells none of its numbers. */
function saysTwice(drafts: readonly Draft[], at: number): boolean {
  const own = drafts[at];
  if (own?.table === undefined || own.kind !== 'value' || own.typed !== undefined || !own.value.some(isFigure) || !/\p{L}/u.test(textOf(own.label))) return false;
  return drafts.some((other, index) => index !== at && other.table === own.table && other.kind === 'value' && other.value.some(isFigure) && keyOf(textOf(other.label)) === keyOf(textOf(own.label)));
}

/** Cells no label or line has a claim to: a name alone, numbers alone, and those of a line read across several columns. */
function looseCells(drafts: readonly Draft[], cells: PageCells): ReadonlySet<PageCell> {
  return new Set(drafts.flatMap((draft) => {
    if (draft.unsure === true && draft.table === undefined) return cells.holding(wordsOf(draft)).filter((cell) => cell.kind !== 'text');
    const own = draft.kind === 'name' || draft.printed !== undefined ? [] : cells.holding(wordsOf(draft));
    const isPair = draft.label.length > 0 && draft.value.length > 0;
    return own.every((cell) => cell.kind === 'name') || (!isPair && own.every((cell) => cell.kind === 'number')) ? own : [];
  }));
}

/** The cells that stand in one table with these: loose names and numbers set as they are, right over, under or beside them. */
function withNeighbours(seed: readonly PageCell[], loose: ReadonlySet<PageCell>, cells: PageCells): PageCell[] {
  const held = new Set(seed);
  const looks = new Set(seed.map((cell) => `${cell.kind} ${lookOfCell(cell)}`));
  const next = (cell: PageCell): PageCell[] => [cells.over(cell), cells.under(cell), cells.left(cell), cells.right(cell)].flatMap((other) => {
    if (!other || held.has(other) || !loose.has(other) || !looks.has(`${other.kind} ${lookOfCell(other)}`)) return [];
    const gap = isBeside(cell, other) ? Math.max(other.x0 - cell.x1, cell.x0 - other.x1) / ACROSS : Math.max(other.top - cell.foot, cell.top - other.foot) / REACH;
    return gap <= Math.max(height(cell), height(other)) ? [other] : [];
  });
  for (const cell of held) for (const other of next(cell)) held.add(other);
  return [...held];
}

/** The names over the columns of these cells, line upon line, where more than one column has one. */
function headOver(table: readonly PageCell[], free: ReadonlySet<PageCell>, cells: PageCells): PageCell[] {
  const held = new Set(table);
  const over = (cell: PageCell): PageCell | null => {
    const name = cells.over(cell);
    return name?.kind === 'name' && free.has(name) && !held.has(name) && cell.top - name.foot <= REACH * height(name) ? name : null;
  };
  const first = [...new Set(table.filter((cell) => cell.kind === 'number').flatMap((cell) => over(cell) ?? []))];
  if (first.length < 2) return [];
  const further = first.flatMap((cell) => {
    const name = over(cell);
    return name && lookOfCell(name) === lookOfCell(cell) ? [name] : [];
  });
  return [...first, ...further];
}

/** The page draws a sign between two numbers of the draft: a sum without it is another number. */
function losesSign(draft: Draft, cells: PageCells, drawn: DrawnOf): boolean {
  if (draft.printed !== undefined || draft.kind === 'name' || draft.value.filter(isFigure).length < 2) return false;
  return cells.holding(draft.value).some((number) => {
    const next = number.kind === 'number' ? cells.right(number) : null;
    if (next?.kind !== 'number') return false;
    const row = rowOf(0, [...number.words, ...next.words]);
    return withDrawnSigns([row], drawn)[0] !== row;
  });
}

const placeOf = (words: readonly Word[]): PrintedPlace[] => [...Map.groupBy(words, (word) => word.page)].map(([page, own]) => ({ page, rects: own.map((word) => [word.x0, word.y0, word.x1, word.y1]) }));

/** The statblock's drafts with every such table as printed. */
export function withPrintedTables(drafts: readonly Draft[], rows: readonly Row[], drawn: DrawnOf): Draft[] {
  const cells = new PageCells(rows);
  const loose = looseCells(drafts, cells);
  const sheet = { cells, names: namesIn(drafts, cells), loose };
  const wrong = drafts.flatMap((draft, at) => {
    const placing = losesSign(draft, cells, drawn) || saysTwice(drafts, at) ? 'shifted' : placingOf(draft, sheet);
    return placing === 'right' ? [] : [placing === 'torn' && draft.table === undefined ? [draft] : tableOf(drafts, at, cells)];
  });
  // Two tables cut wrong side by side may be one.
  const free = new Set([...loose, ...cells.holding(wrong.flat().flatMap(wordsOf))]);
  let out = [...drafts];
  const done = new Set<PageCell>();
  for (const own of wrong) {
    const seed = cells.holding(own.flatMap(wordsOf)).filter((cell) => !done.has(cell));
    if (seed.length === 0) continue;
    const near = withNeighbours(seed, free, cells);
    const table = [...near, ...headOver(near, free, cells)].filter((cell) => !done.has(cell));
    for (const cell of table) done.add(cell);
    for (const place of placeOf(table.flatMap((cell) => cell.words))) out = printedBy(out, rows, place, drawn);
  }
  return out;
}
