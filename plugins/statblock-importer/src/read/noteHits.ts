import { notePlain, noteStart } from './notePreview';
import type { Highlight } from './readerTypes';
import type { SnippetPart } from './searchModel';
import { MIN_SEARCH_CHARS, parseSearchQuery } from './searchQuery';
import { fold, matchedParts, matchesAll } from './sideSearch';

/**
 * What the book's search finds in the user's own words on its highlights, pure: a highlight's note, read without its
 * Markdown, and its name. Each highlight is read and folded once (`notedHighlights`), so a key typed only compares.
 */

/** A highlight the user wrote on, as the search keeps it. */
export interface NotedHighlight {
  readonly id: string;
  readonly page: number;
  /** Its first line's top on its page, in page points. */
  readonly top: number | null;
  readonly text: string;
  readonly name: string | null;
  /** Its note without Markdown's marks; empty for none. */
  readonly note: string;
  /** Its name and its note, folded. */
  readonly folded: readonly [string, string];
}

/**
 * A highlight whose note or name holds every word searched for. Its line is made only for a row shown (`noteLine`):
 * a word in thousands of notes lists them as fast as a word in a few.
 */
export interface NoteHit {
  readonly kind: 'note';
  readonly id: string;
  readonly page: number;
  readonly top: number | null;
  /** The note where it holds a word searched for, else the name. */
  readonly text: string;
  readonly words: readonly string[];
  /** What the highlight is listed by where `text` does not say it: its name, else its text. */
  readonly passage: string;
}

/** The highlights with a note or a name, by page and down each page. */
export function notedHighlights(highlights: readonly Highlight[]): NotedHighlight[] {
  return highlights
    .filter((highlight) => highlight.note || highlight.name)
    .map((highlight) => {
      const note = notePlain(highlight.note ?? '');
      const name = highlight.name ?? null;
      return { id: highlight.id, page: highlight.page, top: highlight.rects[0]?.[1] ?? null, text: highlight.text, name, note, folded: [fold(name ?? ''), fold(note)] as const };
    })
    .sort((a, b) => a.page - b.page || (a.top ?? 0) - (b.top ?? 0));
}

/** The words of `query` as a note is searched for them; none where it is too short to search. */
export function noteWords(query: string): string[] {
  const parsed = parseSearchQuery(query);
  return parsed.charCount < MIN_SEARCH_CHARS ? [] : parsed.terms.map((term) => fold(term.text));
}

/** The hit's line: its text from where its first word found reads in its sentence, the words found marked. */
export function noteLine({ text, words }: Pick<NoteHit, 'text' | 'words'>): SnippetPart[] {
  const from = noteStart(text, words);
  const parts = matchedParts(text.slice(from), words).map((part) => ({ text: part.text, match: part.matched }));
  return from > 0 ? [{ text: '…', match: false }, ...parts] : parts;
}

function hitOf(noted: NotedHighlight, words: readonly string[]): NoteHit {
  const inNote = words.some((word) => noted.folded[1].includes(word));
  return { kind: 'note', id: noted.id, page: noted.page, top: noted.top, text: inNote ? noted.note : noted.name ?? '', words, passage: inNote ? noted.name ?? noted.text : noted.text };
}

/** The highlights of `noted` whose note or name holds every one of `words`, in their order. */
export function noteHits(noted: readonly NotedHighlight[], words: readonly string[]): NoteHit[] {
  if (words.length === 0) return [];
  return noted.filter((each) => matchesAll(each.folded, words)).map((each) => hitOf(each, words));
}
