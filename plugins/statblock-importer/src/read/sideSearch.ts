import { fold, matchesAll, textMatches, type TextRange } from './sideMatch';

export { fold, matchesAll };

/**
 * The side panel's search, pure: an entry matches where every word typed starts a word of its texts, without regard
 * to case or accents (`sideMatch.ts`). Texts are folded once per list (`fold`), so a keystroke only compares strings.
 */

/** The words of what was typed, folded; none where it holds only spaces. */
export function searchWords(query: string): string[] {
  return fold(query).split(/\s+/u).filter((word) => word.length > 0);
}

/** A piece of a text, and whether a word typed is found in it. */
export interface TextPart {
  readonly text: string;
  readonly matched: boolean;
}

/** `text` in pieces, the ones where the words typed are found marked, by its own letters: folding never moves them. */
export function matchedParts(text: string, words: readonly string[]): TextPart[] {
  const { marked } = textMatches(text, words);
  if (marked.length === 0) return [{ text, matched: false }];
  const ranges = [...marked].sort((a, b) => a.start - b.start);
  const parts: TextPart[] = [];
  let at = 0;
  for (const range of ranges) {
    if (range.end <= at) continue;
    const start = Math.max(at, range.start);
    if (start > at) parts.push({ text: text.slice(at, start), matched: false });
    parts.push({ text: text.slice(start, range.end), matched: true });
    at = range.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), matched: false });
  return parts.reduce<TextPart[]>((joined, part) => {
    const last = joined.at(-1);
    if (last && last.matched === part.matched) joined[joined.length - 1] = { text: last.text + part.text, matched: part.matched };
    else joined.push(part);
    return joined;
  }, []);
}

/** Where in `text` the best of what `words` find lies: the words typed in a row, else where most stand closest; `null` where none is found. */
export function bestMatch(text: string, words: readonly string[]): TextRange | null {
  return textMatches(text, words).best;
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
