import type { Row, Word } from './frameWords';
import { cellsOf, cellText, spanOf } from './rowCells';

/** Whether what stands left and right of a free strip are columns of text, or the cells of one line. */

export type Side = readonly Word[];
/** A row's words left and right of the strip. */
export type Sides = readonly [left: Side, right: Side];

/** A label with its value, whole in one line: "Style: 3", "Speed 12". */
function wholePair(side: Side): boolean {
  const text = cellText(side);
  return side.length <= 8 && (/^\p{L}[^:]{1,40}:\s*\S/u.test(text) || (side.length <= 4 && /^\p{L}[\p{L}.&/#' -]*\s[+\u2212\u2013-]?\d+\S?$/u.test(text)));
}

/** Pairs side by side, line for line: a grid, read along its lines. */
export function pairsAbreast(sides: readonly Sides[]): boolean {
  const pairs = sides.filter(([left, right]) => wholePair(left) && wholePair(right)).length;
  return sides.length >= 2 && pairs >= 0.9 * sides.length;
}

const lookOf = (words: Side): string => (words[0] ? `${words[0].face}|${words[0].bold}|${words[0].color}|${Math.round(words[0].size)}` : '');

/** A line set apart from the pairs over and under it, with nothing beside it: it heads both columns under it. */
function crosses(sides: readonly Sides[], at: number): boolean {
  const [own, over, under] = [sides[at], sides[at - 1], sides[at + 1]];
  if (!own || own[1].length > 0 || own[0].length > 4 || !under || !pairsAbreast([under, over ?? under])) return false;
  return lookOf(own[0]) !== lookOf(under[0]);
}

/** The rows around `at` up to the next line that heads both columns. */
export function betweenHeadings(sides: readonly Sides[], at: number): { readonly from: number; readonly to: number } {
  let [from, to] = [at, at];
  while (from > 0 && !crosses(sides, from - 1)) from--;
  while (to < sides.length - 1 && !crosses(sides, to + 1)) to++;
  return { from, to };
}

/** A row of four cells or more, spaced alike: it is a line of its own, though the strip between two columns meets one of its gaps. */
export function evenCells(row: Row | undefined, x0: number, x1: number): boolean {
  const cells = row ? cellsOf(row) : [];
  if (cells.length < 4) return false;
  const gaps = cells.slice(1).map((cell, index) => ({ from: spanOf(cells[index] ?? [])[1], to: spanOf(cell)[0] }));
  const own = gaps.find(({ from, to }) => from <= x0 + 1 && to >= x1 - 1);
  const others = gaps.filter((gap) => gap !== own).map(({ from, to }) => to - from).sort((a, b) => a - b);
  return own !== undefined && own.to - own.from <= 1.5 * (others[Math.floor(others.length / 2)] ?? 0);
}
