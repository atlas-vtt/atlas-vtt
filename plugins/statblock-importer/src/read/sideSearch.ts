/**
 * The side panel's search, pure: an entry matches where every word typed is found somewhere in its texts, without regard
 * to case or accents. Texts are folded once per list (`fold`), so a keystroke only compares strings.
 */

/** Combining marks, which an accented letter leaves once decomposed. */
const MARKS = /\p{M}+/gu;

/** `text` without case or accents: what a search compares. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(MARKS, '').toLowerCase();
}

/** The words of what was typed, folded; none where it holds only spaces. */
export function searchWords(query: string): string[] {
  return fold(query).split(/\s+/u).filter((word) => word.length > 0);
}

/** Whether every word is in one of the folded texts. */
export function matchesAll(folded: readonly string[], words: readonly string[]): boolean {
  return words.every((word) => folded.some((text) => text.includes(word)));
}

/** A piece of a text, and whether a word typed is found in it. */
export interface TextPart {
  readonly text: string;
  readonly matched: boolean;
}

/** `text` in pieces, the ones where a word typed is found marked, by its own letters: folding never moves them. */
export function matchedParts(text: string, words: readonly string[]): TextPart[] {
  if (words.length === 0 || text.length === 0) return [{ text, matched: false }];
  // Where each letter of the folded text came from in `text`.
  const from: number[] = [];
  let folded = '';
  for (let at = 0; at < text.length;) {
    const point = text.codePointAt(at) ?? 0;
    const letter = String.fromCodePoint(point);
    const plain = fold(letter);
    for (let each = 0; each < plain.length; each++) from.push(at);
    folded += plain;
    at += letter.length;
  }
  const marked = new Array<boolean>(text.length).fill(false);
  for (const word of words) {
    for (let found = folded.indexOf(word); found >= 0; found = folded.indexOf(word, found + 1)) {
      const start = from[found] ?? 0;
      const end = found + word.length < from.length ? (from[found + word.length] ?? text.length) : text.length;
      for (let at = start; at < end; at++) marked[at] = true;
    }
  }
  const parts: TextPart[] = [];
  for (let at = 0; at < text.length; at++) {
    const matched = marked[at] ?? false;
    const last = parts.at(-1);
    if (last && last.matched === matched) parts[parts.length - 1] = { text: last.text + (text[at] ?? ''), matched };
    else parts.push({ text: text[at] ?? '', matched });
  }
  return parts;
}

/** An entry of a list as the search keeps it: its texts folded once, and where it stands in an outline. */
export interface Searchable<T> {
  readonly item: T;
  readonly folded: readonly string[];
  readonly depth: number;
}

/** An entry shown by a search: a match, or (in an outline) an entry above one, which shows where it is. */
export interface Found<T> {
  readonly item: T;
  readonly depth: number;
  readonly match: boolean;
}

/**
 * The entries that match `words`, each with the entries above it in the outline (by `depth`, in order), which are shown
 * though they do not match; every entry where there are no words.
 */
export function searchOutline<T>(entries: readonly Searchable<T>[], words: readonly string[]): Found<T>[] {
  if (words.length === 0) return entries.map(({ item, depth }) => ({ item, depth, match: true }));
  const found: Found<T>[] = [];
  // The entries above the one looked at, by depth, not yet shown.
  const above: (Searchable<T> | null)[] = [];
  for (const entry of entries) {
    above.length = entry.depth;
    if (matchesAll(entry.folded, words)) {
      for (const parent of above) if (parent) found.push({ item: parent.item, depth: parent.depth, match: false });
      above.fill(null);
      found.push({ item: entry.item, depth: entry.depth, match: true });
      above.push(null);
    } else {
      above.push(entry);
    }
  }
  return found;
}
