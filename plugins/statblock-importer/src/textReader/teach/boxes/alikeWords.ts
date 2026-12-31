import type { BookLine } from '../../../detect/detectTypes';

/**
 * What tells one statblock's print from another's without knowing a word of it: how a line is set but
 * for its colour, and the words its lines print as names of what follows (the word a line opens with,
 * and any word a figure or a colon stands after: "Bite d6", "Points de vie : 5", "HP 10"). Pure.
 */

interface Setting {
  readonly face: string;
  readonly size: number;
  readonly bold: boolean;
}

const set = new WeakMap<BookLine, Setting>();

/** How the words a line opens with are set: a line's own size is its longest run's, which may be the small print after a name. */
function openingSetting(line: BookLine): Setting {
  const known = set.get(line);
  if (known) return known;
  const first = line.spans.find((span) => !span.symbol && span.text.trim());
  const made = { face: (line.look.split('|')[0] ?? '').split('~')[0] ?? '', size: first?.size ?? line.size, bold: first?.bold ?? false };
  set.set(line, made);
  return made;
}

/** Face, size to half a point and weight. */
export function settingOf(line: BookLine): string {
  const { face, size, bold } = openingSetting(line);
  return `${face}|${Math.round(size * 2) / 2}|${bold ? 'b' : ''}`;
}

/** Names of one kind differ in size by this share at most: a long one is set a little smaller to fit its bar. */
const FITTED = 0.12;

/** Two lines open in one face and weight, at about one size. */
export function setAlike(a: BookLine, b: BookLine): boolean {
  const [one, other] = [openingSetting(a), openingSetting(b)];
  return one.face === other.face && one.bold === other.bold && Math.abs(one.size - other.size) <= FITTED * Math.max(one.size, other.size);
}

const OPENING = /^[^\p{L}]*(\p{L}+)/u;
/** A word that names a value: capitals or a capitalised word before a colon, a figure or a die. */
const NAMING = /(\p{Lu}[\p{L}]+)\s*(?::|[+\-−–]?\d|d\d)/gu;

/** The word a line opens with; null where it goes on with a sentence or opens with no word. */
export function openingWord(line: BookLine): string | null {
  const word = OPENING.exec(line.text)?.[1];
  return word === undefined || word.length < 2 || /^\p{Ll}/u.test(word) ? null : word.toLowerCase();
}

const kept = new WeakMap<BookLine, ReadonlySet<string>>();

/** The words of a line that name a value; with `first`, a statblock's first line, not the word it opens with, which is the creature's. */
export function namingWords(line: BookLine, first = false): ReadonlySet<string> {
  const known = first ? undefined : kept.get(line);
  if (known) return known;
  const words = new Set<string>();
  for (const match of line.text.matchAll(NAMING)) if (match[1] && match[1].length > 1) words.add(match[1].toLowerCase());
  const opening = openingWord(line);
  if (first && opening) words.delete(opening);
  else if (!first) {
    if (opening) words.add(opening);
    kept.set(line, words);
  }
  return words;
}

const recurring = new WeakMap<readonly BookLine[], ReadonlyMap<string, number>>();

/** On how many lines of the Book each word names a value. */
function countsOf(lines: readonly BookLine[]): ReadonlyMap<string, number> {
  const known = recurring.get(lines);
  if (known) return known;
  const counts = new Map<string, number>();
  for (const line of lines) for (const word of namingWords(line)) counts.set(word, (counts.get(word) ?? 0) + 1);
  recurring.set(lines, counts);
  return counts;
}

/** A word printed so on this many lines may be one the kind has; one printed less is this creature's own. */
const PRINTED = 3;
/** Words it takes to go by. */
const ENOUGH = 3;

/**
 * The words that tell the kind: those two of its examples share, where there are enough; else those
 * of the examples the Book prints again and again, where there are enough; else all of them.
 */
export function kindWords(lines: readonly BookLine[], examples: readonly ReadonlySet<string>[]): ReadonlySet<string> {
  const own = new Map<string, number>();
  for (const words of examples) for (const word of words) own.set(word, (own.get(word) ?? 0) + 1);
  const shared = [...own].flatMap(([word, count]) => (count > 1 ? [word] : []));
  if (shared.length >= ENOUGH) return new Set(shared);
  const printed = countsOf(lines);
  const again = [...own.keys()].filter((word) => (printed.get(word) ?? 0) >= PRINTED);
  return new Set(again.length >= ENOUGH ? again : own.keys());
}
