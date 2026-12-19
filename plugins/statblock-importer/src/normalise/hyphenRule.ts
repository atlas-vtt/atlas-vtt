import type { HyphenDecision } from '../pipeline/analysisTypes';

/**
 * Line-end hyphens, decided once for the book: a hyphen stays when the book writes the word with
 * a hyphen elsewhere and never closed up (a book that breaks lines only at real compounds), goes
 * when the book writes it only closed up, and otherwise stays and is flagged. A soft hyphen is
 * always a break. The GM can flip a word (`overrides`).
 */

const HARD_HYPHEN = /(\p{L}+)[-\u2010\u2011]\s*$/u;
const SOFT_HYPHEN = /(\p{L}+)\u00ad\s*$/u;
const NEXT_WORD = /^\s*(\p{Ll}\p{L}*)/u;
const WORD = /\p{L}+(?:[-\u2010\u2011]\p{L}+)*/gu;

export interface HyphenBreak {
  readonly left: string;
  readonly right: string;
  readonly soft: boolean;
}

export interface HyphenOverride {
  /** The word as the GM wants it: `well-known` keeps the hyphen, `wellknown` closes it up. */
  readonly word: string;
  readonly keep: boolean;
}

export function hyphenKey(left: string, right: string): string {
  return `${left.toLowerCase()}|${right.toLowerCase()}`;
}

/** The word broken at the end of `line` and continued at the start of `next`, if any. */
export function lineEndBreak(line: string, next: string): HyphenBreak | null {
  const following = NEXT_WORD.exec(next)?.[1];
  if (!following) return null;
  const soft = SOFT_HYPHEN.exec(line)?.[1];
  if (soft) return { left: soft, right: following, soft: true };
  const hard = HARD_HYPHEN.exec(line)?.[1];
  return hard ? { left: hard, right: following, soft: false } : null;
}

/** Counts every word and hyphenated compound of `text`, in lower case. */
export function countWordForms(text: string, counts: Map<string, number>): void {
  for (const match of text.matchAll(WORD)) {
    const word = match[0].toLowerCase().replace(/[\u2010\u2011]/g, '-');
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
}

export function decideHyphen(broken: HyphenBreak, counts: ReadonlyMap<string, number>, overrides: readonly HyphenOverride[] = []): HyphenDecision {
  const left = broken.left.toLowerCase();
  const right = broken.right.toLowerCase();
  const hyphenated = `${left}-${right}`;
  const closed = `${left}${right}`;
  const override = overrides.find((entry) => entry.word.toLowerCase() === hyphenated || entry.word.toLowerCase() === closed);
  if (override) return override.keep ? 'keep' : 'join';
  if (broken.soft) return 'join';
  const withHyphen = counts.get(hyphenated) ?? 0;
  const closedUp = counts.get(closed) ?? 0;
  if (withHyphen > 0 && closedUp === 0) return 'keep';
  if (closedUp > 0 && withHyphen === 0) return 'join';
  return 'unsure';
}
