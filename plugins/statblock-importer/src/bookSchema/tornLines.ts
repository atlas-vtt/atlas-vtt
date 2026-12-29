import type { Row, Word } from './frameWords';
import { textOf } from './printedLines';
import { labelLike } from './rowCells';
import { BARE } from './valueTables';

/**
 * What a reader sees on the page of a cut gone wrong: numbers torn from the words they stand beside, or a sentence
 * broken by what stands beside it. Two ways to read the same rows are compared by it, without knowing the layout.
 */

const isBare = (words: readonly Word[]): boolean => words.length > 0 && words.every((word) => BARE.test(word.text)) && words.some((word) => /\d/.test(word.text));

type Sides = readonly (readonly [left: readonly Word[], right: readonly Word[]])[];

/** Lines of nothing but numbers on one side of the cut that have words beside them, and no name right over or under them in their own column. */
export function tornNumbers(sides: Sides): number {
  const torn = (side: 0 | 1): number => {
    const own = sides.filter((each) => each[side].length > 0);
    const named = (at: number): boolean => own[at] !== undefined && labelLike(own[at][side]);
    return own.filter((each, at) => isBare(each[side]) && !named(at - 1) && !named(at + 1) && /\p{L}/u.test(textOf(each[side === 0 ? 1 : 0]))).length;
  };
  return torn(0) + torn(1);
}

/** Whether the line below goes on with the sentence of this one. */
function runsOn(above: readonly Word[], below: readonly Word[]): boolean {
  if (above.length < 2 || below.length === 0) return false;
  const text = textOf(above);
  return above.at(-1)?.hyphen === 'join' || (/^\p{Ll}/u.test(below[0]?.text ?? '') && !/[.!?:;]$/.test(text)) || (/,$/.test(text) && above.length >= 4);
}

/** Lines that run on in the next one of their side while the other side has words between them: read across they are broken. */
export function brokenSentences(sides: Sides): number {
  return sides.slice(1).filter((below, at) => {
    const above = sides[at];
    if (!above) return false;
    return (runsOn(above[0], below[0]) && above[1].length > 0) || (runsOn(above[1], below[1]) && below[0].length > 0);
  }).length;
}

const isNumbered = (words: readonly Word[]): boolean => words.length >= 2 && words.length <= 5 && /^\p{Lu}/u.test(words[0]?.text ?? '') && BARE.test(words.at(-1)?.text ?? '');

/** Names with their number down the left and beside each what it does ("Claws +8 | close, damage 6"): the lines of a table without a head. Two lists of such names are columns. */
function namesWithNumbers(sides: Sides): boolean {
  const own = sides.filter(([left]) => left.length > 0);
  return own.length >= 2 && own.every(([left, right]) => isNumbered(left) && /\p{L}/u.test(textOf(right))) && !own.every(([, right]) => isNumbered(right));
}

/** Whether the rows are better read as they stand on the page than side by side. */
export function readsAcross(rows: readonly Row[], middle: number): boolean {
  const sides = rows.map((row) => [row.words.filter((word) => word.x0 < middle), row.words.filter((word) => word.x0 >= middle)] as const);
  return namesWithNumbers(sides) || tornNumbers(sides) > Math.max(1, 2 * brokenSentences(sides));
}
