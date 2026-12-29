import { isBeside, isOverlapping, lookOfCell, type PageCell, type PageCells } from './pageCells';

/** The ways from a number to a name, over, under or beside it, and how near things stand along them. Pure. */

/** Two gaps this much alike are one spacing: the nearer name is none. */
export const CLOSER = 0.75;
/** From here on (em) a space along a line is more than one between words. */
export const WIDE_EM = 1.5;

/** What stands on both sides of a number, across the page or down it. */
export interface Way { readonly along: 'row' | 'column'; readonly to: (cell: PageCell) => PageCell | null; readonly from: (cell: PageCell) => PageCell | null; readonly gap: (a: PageCell, b: PageCell) => number }

export const down = (a: PageCell, b: PageCell): number => Math.max(a.top, b.top) - Math.min(a.foot, b.foot);
export const across = (a: PageCell, b: PageCell): number => Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);

/** The way from a number to its label: up, down, left or right. */
export function wayTo(label: PageCell, number: PageCell, cells: PageCells): Way | null {
  if (isBeside(label, number)) {
    const isBefore = label.x0 < number.x0;
    return { along: 'row', to: (cell) => (isBefore ? cells.left(cell) : cells.right(cell)), from: (cell) => (isBefore ? cells.right(cell) : cells.left(cell)), gap: across };
  }
  if (!isOverlapping(label, number)) return null;
  const isOver = label.top < number.top;
  return { along: 'column', to: (cell) => (isOver ? cells.over(cell) : cells.under(cell)), from: (cell) => (isOver ? cells.under(cell) : cells.over(cell)), gap: down };
}

/** The label ends its line and the number begins the next: the text goes on there. */
export function wraps(label: PageCell, number: PageCell, cells: PageCells): boolean {
  const [next, before] = [cells.right(label), cells.left(number)];
  const isLast = next === null || across(label, next) > sizeOf(label);
  const isFirst = before === null || across(before, number) > sizeOf(number);
  return isLast && isFirst && label.top < number.top && number.top - label.foot < 1.5 * sizeOf(number) && number.x0 < label.x1;
}

export const sizeOf = ({ words }: PageCell): number => Math.max(...words.map((word) => word.size));

/** Numbers set flush under each other have a column of their own, however far from their names. */
export function isFlush(number: PageCell, cells: PageCells): boolean {
  return [cells.over(number), cells.under(number)].some((other) => other?.kind === 'number' && Math.min(Math.abs(other.x0 - number.x0), Math.abs(other.x1 - number.x1), Math.abs(other.x0 + other.x1 - number.x0 - number.x1) / 2) < 1.5);
}

/**
 * With even spaces a line or a column of names and numbers in turn says by its ends which belong together: here a number
 * stands at the label's end of it, and it does not go on from the line above.
 */
export function isOdd(label: PageCell, number: PageCell, way: Way, cells: PageCells): boolean {
  let [last, at] = [label, way.to(label)];
  const most = way.along === 'row' ? Infinity : Math.max(at ? way.gap(label, at) : 0, way.gap(label, number)) / CLOSER;
  // Beside a name may stand several numbers of its own; under each other every one has a name.
  const goes = (from: PageCell, to: PageCell): boolean => to.kind !== 'text' && (to.kind !== from.kind || (way.along === 'row' && to.kind === 'number')) && (way.along === 'row' || to.kind !== 'number' || lookOfCell(to) === lookOfCell(number)) && way.gap(from, to) <= most;
  while (at && goes(last, at)) [last, at] = [at, way.to(at)];
  return last.kind === 'number' && !(way.along === 'row' && goesOn(last, cells));
}

/** The line above this one, which begins with a number, ends without one. */
function goesOn(first: PageCell, cells: PageCells): boolean {
  const over = cells.all.filter((cell) => cell.row < first.row && cell.foot <= first.top + 1 && first.top - cell.foot < sizeOf(first) && cell.x1 > first.x0).sort((a, b) => b.row - a.row || b.x1 - a.x1)[0];
  return over !== undefined && over.kind !== 'number';
}
