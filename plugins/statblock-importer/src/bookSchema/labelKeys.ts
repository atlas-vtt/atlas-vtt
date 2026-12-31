import { keyOf } from './printedLines';

/** One key for the ways a book spells a label: its case and marks, a plural, a slip of one letter. */

/** Letters to change, add, drop or swap to turn one word into the other, given up beyond `most`. */
export function lettersApart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let above = Array.from({ length: b.length + 1 }, (_, at) => at);
  let before = above;
  for (let row = 1; row <= a.length; row++) {
    const line = [row];
    for (let at = 1; at <= b.length; at++) {
      const swapped = row > 1 && at > 1 && a[row - 1] === b[at - 2] && a[row - 2] === b[at - 1] ? (before[at - 2] ?? 0) + 1 : Infinity;
      line.push(Math.min((above[at] ?? 0) + 1, (line[at - 1] ?? 0) + 1, (above[at - 1] ?? 0) + Number(a[row - 1] !== b[at - 1]), swapped));
    }
    before = above;
    above = line;
  }
  return above[b.length] ?? 0;
}

/** Short labels ("STR", "SIZ") differ by a letter and mean another thing. */
const LEAST_LETTERS = 5;

const sameWord = (a: string, b: string): boolean => Math.min(a.length, b.length) >= LEAST_LETTERS && !/\d/.test(a + b) && (a === `${b}s` || b === `${a}s` || lettersApart(a, b, 1) <= 1);

/**
 * The key each label goes by: its own, or that of the spelling more statblocks print. Two labels one
 * statblock holds side by side are two labels, however alike.
 */
export function labelKeys(blocks: readonly (readonly string[])[]): (label: string) => string {
  const frames = new Map<string, Set<number>>();
  blocks.forEach((labels, at) => {
    for (const label of labels) frames.set(keyOf(label), (frames.get(keyOf(label)) ?? new Set()).add(at));
  });
  const ranked = [...frames].sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1));
  const canonical = new Map<string, string>();
  for (const [key, own] of ranked) {
    const usual = ranked.find(([other, theirs]) => canonical.get(other) === other && sameWord(key, other) && ![...own].some((frame) => theirs.has(frame)));
    canonical.set(key, usual?.[0] ?? key);
  }
  return (label) => canonical.get(keyOf(label)) ?? keyOf(label);
}
