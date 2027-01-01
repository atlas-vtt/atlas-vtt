import { CLOSER, down, sizeOf } from './cellWays';
import type { Word } from './frameWords';
import { isBeside, isOverlapping, type PageCell, type PageCells } from './pageCells';
import { cellsIn } from './rowCells';

/** Labels cut from more than one name, told by where their words stand. Pure. */

/** Whether the lower line of a name beside its numbers is a name of its own: as far from the upper one as from the next, and neither set in nor going on in small letters. */
function isOwnLine(upper: PageCell, lower: PageCell, own: readonly PageCell[], cells: PageCells): boolean {
  if (cells.right(own.at(-1) ?? lower)?.kind !== 'number' || !isOverlapping(upper, lower) || isBeside(upper, lower)) return false;
  const last = own.at(-1) ?? lower;
  const next = cells.under(last);
  const isSetIn = lower.x0 > upper.x0 + 0.4 * sizeOf(upper) && Math.abs(upper.x0 + upper.x1 - lower.x0 - lower.x1) >= 3;
  return next?.kind === 'name' && down(upper, lower) > CLOSER * down(last, next) && !isSetIn && /^\p{Lu}/u.test(lower.words[0]?.text ?? '');
}

/** A name with a number inside it, or two names with room for a number between them, was cut from more than one cell. */
export function isTorn(label: readonly Word[], isTable: boolean, cells: PageCells): boolean {
  const own = cells.holding(label);
  const lines = Map.groupBy(own, (cell) => cell.row);
  const pairs = own.slice(1).map((lower, at): readonly [PageCell, PageCell] => [own[at] ?? lower, lower]);
  const isTwo = isTable && pairs.some(([upper, lower]) => isOwnLine(upper, lower, own, cells));
  const isFarApart = pairs.some(([upper, lower]) => down(upper, lower) > 1.5 * sizeOf(lower) && cells.under(upper) === lower);
  return isTwo || isFarApart || (lines.size > 1 && own.some((cell) => cell.kind === 'number')) || (own.every((cell) => cell.kind === 'name') && [...lines.values()].some((line) => cellsIn(line.flatMap((cell) => cell.words)).length > 1));
}
