/**
 * What a kind's names begin with that is no part of a name: a list number ("1. Marsh Hag",
 * "4.Bog Witch") or a count ("3 wolves", "d4 hired blades"). It is decided per kind, from the lines
 * the book sets in its names' looks (its records' names, and headings of the same kind that no
 * record holds yet): a prefix shape is the book's way of setting names once this many of them
 * carry it, so one creature truly named with a number in a kind of plain names keeps it.
 */

const SHARED_PREFIX = 2;

const LIST_NUMBER = /^\d{1,3}\s*[.)]\s*(?=\p{L})/u;
/** A number or a dice expression ("10", "d4", "2d6+1") standing before a word. */
const COUNT = /^(\d{1,3}|\d{0,2}d\d{1,3}(?:\s*[+-]\s*\d{1,3})?)\s+(?=\p{L})/iu;

export interface NameAndCount {
  readonly name: string;
  /** The count printed before the name, where the kind prints one. */
  readonly count: string | null;
}

/** The reading of each name of one kind, in order, by the lines set in its names' looks (`heads`). */
export function splitNamePrefixes(names: readonly string[], heads: readonly string[]): NameAndCount[] {
  const shared = (carries: (name: string) => boolean): boolean => heads.filter((head) => carries(head.trim())).length >= SHARED_PREFIX;
  const listed = shared((name) => LIST_NUMBER.test(name));
  const counted = shared((name) => !LIST_NUMBER.test(name) && COUNT.test(name));
  return names.map((name) => {
    if (listed && LIST_NUMBER.test(name)) return { name: name.replace(LIST_NUMBER, ''), count: null };
    const count = counted ? COUNT.exec(name) : null;
    if (!count?.[1]) return { name, count: null };
    const rest = name.slice(count[0].length);
    return { name: rest.charAt(0).toUpperCase() + rest.slice(1), count: count[1].toLowerCase() };
  });
}
