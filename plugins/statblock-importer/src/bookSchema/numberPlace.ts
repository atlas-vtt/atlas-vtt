import { CLOSER, down, isFlush, isOdd, sizeOf, wayTo, WIDE_EM, wraps, type Way } from './cellWays';
import { cellOf, isBeside, isOverlapping, lookOfCell, type PageCell, type PageCells } from './pageCells';

/** Whether a number is a label's by where the two stand, with no other name between them and none as near on its other side. Pure. */

/** What a number's place is asked against: the cells, and which of them are names (the label of a number, or alone), and which no label or line has a claim to. */
export interface Sheet { readonly cells: PageCells; readonly names: ReadonlySet<PageCell>; readonly loose: ReadonlySet<PageCell> }

/** The other names of the statblock set as this one have their numbers much nearer: a line between them is missing. */
function isFurther(label: PageCell, gap: number, number: PageCell, { cells, names }: Sheet): boolean {
  if (gap < 1.5 * Math.max(sizeOf(number), sizeOf(label))) return false;
  const towards = (cell: PageCell): PageCell | null => (label.top < number.top ? cells.under(cell) : cells.over(cell));
  // A name beside it on two lines reaches down to the number's line.
  const reaches = (name: PageCell): boolean => {
    let at = towards(name);
    while (at?.kind === 'name') at = towards(at);
    return at?.kind === 'number' && isBeside(at, number);
  };
  if ([...names].some((name) => name !== label && isBeside(name, label) && reaches(name))) return false;
  const others = [...names].filter((name) => name !== label && lookOfCell(name) === lookOfCell(label)).flatMap((name) => {
    const beside = towards(name);
    return beside?.kind === 'number' && lookOfCell(beside) === lookOfCell(number) ? [down(name, beside)] : [];
  });
  return gap > 3 * Math.max(1, Math.min(...others));
}

/** The number next to a label on its far side has a name of its own there. */
function hasOther(number: PageCell, label: PageCell, way: Way): boolean {
  const name = way.to(number);
  return name?.kind === 'name' && way.gap(number, name) < way.gap(label, number) / CLOSER;
}

/** Whether `number` is the label's: nothing between them but numbers of the same label, and no name as near behind it. */
export function stands(labels: readonly PageCell[], number: PageCell, own: ReadonlySet<PageCell>, sheet: Sheet, isTable: boolean): boolean {
  const { cells, names } = sheet;
  const label = cellOf(labels.flatMap((cell) => cell.words), labels[0]?.row ?? 0);
  // Set on its side, or one drawn over the other: nothing says how they stand.
  if (isOverlapping(label, number) && down(label, number) < -0.5 * (number.foot - number.top)) return true;
  const way = wayTo(label, number, cells);
  if (!way && isBeside(cellOf([...own].filter((cell) => cell.kind !== 'number').flatMap((cell) => cell.words), label.row), number)) return true;
  if (!way) return (!isTable && wraps(labels.at(-1) ?? label, number, cells));
  let [at, next, last] = [number, way.to(number), 0];
  while (next && !labels.includes(next) && own.has(next)) {
    last = Math.max(last, way.gap(at, next));
    [at, next] = [next, way.to(next)];
  }
  // The number stands at the middle of a name on several lines, beside none of them.
  if (!next && labels.length > 1 && isBeside(label, number)) return true;
  if (!next || !labels.includes(next)) return (!isTable && wraps(labels.at(-1) ?? label, number, cells));
  // Numbers with room for another line, or another pair, between them have not one label.
  if (last > 1.5 * sizeOf(number) && last > 3 * way.gap(at, next) && !(way.along === 'row' && isFlush(number, cells))) return false;
  const [gap, behind, beyond] = [way.gap(at, next), way.from(number), way.to(next)];
  if (way.along === 'column' && isFurther(next, gap, number, sheet)) return false;
  // The label has another number nearer to it.
  if (way.along === 'column' && beyond?.kind === 'number' && way.gap(next, beyond) < CLOSER * gap && lookOfCell(beyond) === lookOfCell(number) && !hasOther(beyond, next, way)) return false;
  // A comma or a stop closes what stands before it.
  if (!behind || (way.along === 'row' && /[.,;]$/.test(number.words.at(-1)?.text ?? ''))) return true;
  // What the value goes on with is no name, unless it is set as the label is, and the number beside it is not.
  const isWord = behind.kind !== 'name' || lookOfCell(behind) !== lookOfCell(next) || (isBeside(behind, number) && lookOfCell(number) === lookOfCell(next));
  if (own.has(behind) ? isWord : !names.has(behind)) return true;
  const other = way.gap(number, behind);
  // Along a line of text every name is as near as the next; only a wide space tells.
  const isNearer = other < CLOSER * gap && (way.along === 'column' || (gap > WIDE_EM * sizeOf(number) && !isFlush(number, cells)));
  if (isNearer) return false;
  return (way.along === 'column' && other >= gap / CLOSER) || lookOfCell(behind) !== lookOfCell(next) || !isOdd(next, number, way, cells);
}
