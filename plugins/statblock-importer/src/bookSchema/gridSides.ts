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

/** One short value: a number, a dash, or a code of a few letters ("CT: no"). */
const VALUE = /^[+\u2212\u2013-]?\d[\d/+.,%*d]*$|^[\u2014\u2013-]$|^\p{L}{1,3}$/u;

/** "KEN: 8  AGI: 5  WIT: 7": the labels and values of a line that holds nothing else, or null. */
export function pairsAlong(words: Side): { readonly label: Word[]; readonly value: Word[] }[] | null {
  const pairs: { label: Word[]; value: Word[] }[] = [];
  let label: Word[] = [];
  for (const word of words) {
    if (closed(label)) {
      if (!VALUE.test(word.text)) return null;
      pairs.push({ label, value: [word] });
      label = [];
    } else if (/^\p{L}[\p{L}.'\u2019-]*:?$/u.test(word.text) && label.length < 4) label.push(word);
    else return null;
  }
  return pairs.length >= 2 && label.length === 0 && pairs.some(({ value }) => /\d/.test(value[0]?.text ?? '')) ? pairs : null;
}

/** "HD 3 AC 12 Move 120' (60') swim": three names or more, each with its number and what is said of it in small letters or brackets, or null. */
export function numbersAlong(words: Side): { readonly label: Word[]; readonly value: Word[] }[] | null {
  const pairs: { label: Word[]; value: Word[] }[] = [];
  let label: Word[] = [];
  for (const word of words) {
    const last = pairs.at(-1);
    if (/^\p{Lu}[\p{L}.'\u2019-]*$/u.test(word.text) && label.length < 3) label.push(word);
    else if (label.length > 0 && /^[+\u2212\u2013-]?\d[\d/+d]*['\u2019"\u201d%]?$/.test(word.text)) {
      pairs.push({ label, value: [word] });
      label = [];
    } else if (last && label.length === 0 && last.value.length < 4 && /^\([^()]*\)$|^\p{Ll}{1,5}\.?$/u.test(word.text)) last.value.push(word);
    else return null;
  }
  return pairs.length >= 3 && label.length === 0 ? pairs : null;
}

const closed = (label: Side): boolean => label.at(-1)?.text.endsWith(':') === true;

const lookOf = (words: Side): string => (words[0] ? `${words[0].face}|${words[0].bold}|${words[0].color}|${Math.round(words[0].size)}` : '');

/** A line set apart from what stands over and under it, with nothing beside it: it heads both columns under it. */
function crosses(sides: readonly Sides[], at: number): boolean {
  const [own, over, under] = [sides[at], sides[at - 1], sides[at + 1]];
  if (!own || own[1].length > 0 || own[0].length > 4 || !under || lookOf(own[0]) === lookOf(under[0])) return false;
  if (pairsAbreast([under, over ?? under])) return true;
  // Both columns stop over it and go on under it together, and it is larger than either.
  const [y0, y1, size] = [own[0][0]?.y0 ?? 0, own[0][0]?.y1 ?? 0, own[0][0]?.size ?? 0];
  const clear = [...sides.slice(Math.max(0, at - 2), at), ...sides.slice(at + 1, at + 3)].flatMap(([, right]) => right).every((word) => Math.min(word.y1, y1) - Math.max(word.y0, y0) < 0.25 * (y1 - y0));
  return clear && under[0].length > 0 && under[1].length > 0 && [...under[0], ...under[1]].every((word) => size > 1.12 * word.size);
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
