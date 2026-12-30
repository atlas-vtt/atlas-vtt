import { across, CLOSER, down, isFlush, sizeOf, WIDE_EM } from './cellWays';
import type { Draft } from './drafts';
import type { Row, Word } from './frameWords';
import { stands, type Sheet } from './numberPlace';
import { cellOf, isBeside, isFigure, isOverlapping, lookOfCell, PageCells, type PageCell } from './pageCells';
import { lookOf } from './printedLines';
import { cellsIn, TABLE_GAP_EM } from './rowCells';
import { isTorn } from './tornNames';

/**
 * Whether each number of a statblock stands on the page where its label says. Whatever rule cut the table, a number that fails is another name's,
 * or no one can tell. Pure.
 */

const isNumbered = (draft: Draft): boolean => (draft.kind === 'value' || draft.kind === 'entry') && draft.sure !== true && (draft.typed === undefined || draft.cells !== undefined) && draft.printed === undefined && (draft.cells !== undefined || draft.label.some((word) => /[\p{L}%#]/u.test(word.text)));

/** The numbers a value holds as a table's cell: all of it, or the one it opens with. */
function numbersOf(value: readonly Word[]): readonly Word[] {
  const written = value.filter((word) => !word.symbol);
  if (written.every(isFigure)) return written;
  const end = written.findIndex((word) => !isFigure(word));
  return written.slice(0, Math.min(1, end));
}

/** A cell of a table with named columns stands under its column's name, and under no other as well. */
function standsIn(column: readonly Word[], words: readonly Word[], columns: readonly (readonly Word[])[], cells: PageCells): boolean {
  const [own, ...others] = cells.holding(words).sort((a, b) => Number(b.kind === 'number') - Number(a.kind === 'number'));
  if (own?.kind !== 'number' || column.length === 0) return true;
  // A name set as the column's under the number is the number's own.
  if (cells.holding(column).some((head) => others.some((other) => other.kind === 'name' && !isBeside(own, other) && lookOfCell(other) === lookOfCell(head)))) return false;
  const spans = columns.filter((each) => each.length > 0).map((each) => ({ each, x0: Math.min(...each.map((word) => word.x0)), x1: Math.max(...each.map((word) => word.x1)) }));
  // What stands together goes by where all of it stands.
  return [...Map.groupBy(cells.holding(words), (cell) => cell.row).values()].flatMap((line) => cellsIn(line.flatMap((cell) => cell.words), TABLE_GAP_EM)).filter((cell) => cell.some(isFigure)).map((cell) => cellOf(cell, own.row)).every((cell) => spans.some(({ each, ...span }) => each === column && isOverlapping(span, cell)) && !spans.some(({ each, ...span }) => each !== column && isOverlapping(span, cell)));
}

/** The number opens or closes what stands under the label as one ("+110 claw", "1 a round"), and under no name beside it. */
function isUnderAll(label: PageCell, number: PageCell, value: readonly Word[], cells: PageCells): boolean {
  const line = cellOf(value.filter((word) => cells.holding([word]).some((cell) => cell.row === number.row)), number.row);
  return line.kind !== 'number' && isOverlapping(label, line) && !isBeside(label, line) && cells.all.every((other) => other === label || !isBeside(label, other) || !isOverlapping(other, line));
}

/** A name with nothing of its own, set as the label is, stands beside the number, which was given to one over or under it. */
function isAnswered(labels: readonly PageCell[], number: PageCell, own: ReadonlySet<PageCell>, { cells, loose }: Sheet): boolean {
  // In a line of several numbers it is the line's name.
  if ([...own].some((cell) => cell !== number && isBeside(cell, number)) || cells.all.some((cell) => cell !== number && cell.row === number.row && cell.kind === 'number')) return false;
  return [cells.left(number), cells.right(number)].some((name) => name?.kind === 'name' && loose.has(name) && across(name, number) < 2 * sizeOf(number) && labels.some((label) => lookOfCell(label) === lookOfCell(name)));
}

/** A number set as this one stands right beside it, or in its column where the names stand over or under it, and has no name: the table goes on where its names were not read. */
function hasOrphan(number: PageCell, labels: readonly PageCell[], own: ReadonlySet<PageCell>, { cells, loose }: Sheet): boolean {
  const isColumn = !labels.some((label) => isBeside(label, number));
  return [cells.left(number), cells.right(number), ...(isColumn ? [cells.over(number), cells.under(number)] : [])].some((other) => other?.kind === 'number' && !own.has(other) && loose.has(other) && lookOfCell(other) === lookOfCell(number)
    && (isBeside(other, number) ? across(other, number) < 6 * sizeOf(number) : down(other, number) < 2 * sizeOf(number))
    // Its own name was read as a line by itself.
    && ![cells.over(other), cells.under(other), cells.left(other), cells.right(other)].some((name) => name?.kind === 'name' && loose.has(name)));
}

/** Names and numbers in pairs along a line stand as near in each: one far from its name has lost its own. */
function isFar(labels: readonly PageCell[], number: PageCell, { cells, names }: Sheet): boolean {
  const label = labels.find((each) => each === cells.left(number) || each === cells.right(number));
  const gap = label ? across(label, number) : 0;
  if (!label || gap < WIDE_EM * sizeOf(number) || isFlush(number, cells)) return false;
  const isBefore = label.x0 < number.x0;
  const others = cells.all.filter((cell) => cell !== number && cell.row === number.row && cell.kind === 'number').flatMap((cell) => {
    const name = isBefore ? cells.left(cell) : cells.right(cell);
    return name && names.has(name) ? [across(name, cell)] : [];
  });
  return others.length > 0 && gap > 3 * Math.max(1, ...others);
}

/** A number set in brackets, or alone, that begins the line under the value goes on with it. */
const isRest = (number: PageCell, first: PageCell | undefined, cells: PageCells): boolean => first !== undefined && number !== first && !isBeside(first, number) && cells.left(number) === null && (/^\(/.test(number.words[0]?.text ?? '') || cells.right(number)?.kind !== 'name');

/** Under the first number, itself under its label, stands a name set as the label is over a further number. */
function holdsNames(labels: readonly PageCell[], number: PageCell, own: ReadonlySet<PageCell>): boolean {
  const looks = new Set(labels.map(lookOfCell));
  const isName = (cell: PageCell): boolean => !labels.includes(cell) && cell.kind === 'name' && cell.top > number.foot && looks.has(lookOfCell(cell)) && ![...own].some((other) => other.kind === 'number' && isBeside(other, cell));
  return !labels.some((label) => isBeside(label, number)) && [...own].some((cell) => isName(cell) && [...own].some((other) => other.kind === 'number' && other.top > cell.foot));
}

/** Further than this (em) along a line stands another table. */
const REACH_EM = 12;

/** A name in the value belongs to a number of it: it is set as the label is over a number set otherwise, or stands between two with nothing beside it, where a line of the table has a cell in every column. */
function headsNumbers({ label, value }: Draft, cells: PageCells): boolean {
  const looks = new Set(label.map(lookOf));
  const own = cells.holding(value);
  const numbers = own.filter((cell) => cell.kind === 'number');
  const isOf = (cell: PageCell): boolean => cell.words.some((word) => looks.has(lookOf(word)));
  const isAlone = (name: PageCell): boolean => [cells.left(name), cells.right(name)].every((beside) => !beside || across(name, beside) > REACH_EM * sizeOf(name));
  const bare = numbers.filter((number) => !own.some((other) => other !== number && isBeside(other, number)));
  return own.some((name) => name.kind === 'name' && ((isOf(name) && numbers.some((number) => number.top > name.foot && !isOf(number)))
    || (isAlone(name) && bare.some((number) => number.top > name.foot) && bare.some((number) => number.foot < name.top))));
}

/** Whether a line of names heads the numbers under it: none of them stands nearer to a number over it. */
export function isHead(names: readonly Word[], rows: readonly Row[]): boolean {
  const cells = new PageCells(rows);
  return cells.holding(names).every((name) => {
    const [over, under] = [cells.over(name), cells.under(name)];
    return over?.kind !== 'number' || (under !== null && down(over, name) >= CLOSER * down(name, under));
  });
}

/** `torn`: the label is more than one name; `shifted`: a number stands where another name is as near. */
export type Placing = 'right' | 'torn' | 'shifted';

/** Whether every number of the draft stands where its label says. */
export function placingOf(draft: Draft, sheet: Sheet): Placing {
  const { cells } = sheet;
  if (!isNumbered(draft)) return 'right';
  const numbers = cells.holding(numbersOf(draft.value));
  if (draft.table !== undefined && headsNumbers(draft, cells)) return 'shifted';
  if (numbers.length === 0 && !draft.cells) return 'right';
  if (isTorn(draft.label, draft.table !== undefined, cells)) return 'torn';
  const labels = cells.holding(draft.label);
  if (draft.cells) return draft.cells.every((cell) => standsIn(cell.column, cell.words, (draft.cells ?? []).map((each) => each.column), cells)) ? 'right' : 'shifted';
  const own = new Set(cells.holding([...draft.label, ...draft.value]));
  if (numbers[0] && (isAnswered(labels, numbers[0], own, sheet) || holdsNames(labels, numbers[0], own) || isFar(labels, numbers[0], sheet))) return 'shifted';
  if (draft.kind === 'value' && numbers.some((number) => hasOrphan(number, labels, own, sheet))) return 'shifted';
  const isAlike = (number: PageCell): boolean => labels.some((label) => cells.isApart(label, number) || isUnderAll(label, number, draft.value, cells)) || isRest(number, numbers[0], cells);
  const ok = numbers.every((number) => isAlike(number) || stands(labels, number, own, sheet, draft.table !== undefined));
  return ok ? 'right' : 'shifted';
}

/** "Human forest scout.": words that end in a full stop open a text. */
const isSentence = ({ words }: PageCell): boolean => words.length >= 3 && words.at(-1)?.text.endsWith('.') === true;

/** The cells that are the whole label of a number, or a whole piece by themselves. */
export function namesIn(drafts: readonly Draft[], cells: PageCells): ReadonlySet<PageCell> {
  return new Set(drafts.flatMap((draft) => {
    const [label, value] = [cells.holding(draft.label), cells.holding(draft.value)];
    const alone = value.length === 0 ? label : label.length === 0 ? value : [];
    return [...(value.some((cell) => cell.kind === 'number') ? label : []), ...alone].filter((cell) => cell.kind === 'name' && !isSentence(cell));
  }));
}
