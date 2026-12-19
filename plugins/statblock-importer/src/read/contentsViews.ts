import type { OutlineEntry } from '../source/pdfTypes';
import { indexEntries } from './outlineIndexes';

/**
 * What of a book's outline the contents list shows: the book's own entries (`all`), its chapters alone, or one of the
 * outline's lists that name earlier pages again (`indexEntries`), `at` its place among the outline's top entries.
 */
export type ContentsView = { readonly kind: 'all' } | { readonly kind: 'chapters' } | { readonly kind: 'index'; readonly at: number };

export const ALL_CONTENTS: ContentsView = { kind: 'all' };

export interface ContentsChoices {
  /** The outline has entries under its chapters, so the chapters alone are fewer than all. */
  readonly chapters: boolean;
  /** The outline's own lists, by the names the book gives them. */
  readonly indexes: readonly { readonly at: number; readonly title: string }[];
}

/** The book's own entries: the outline without its lists that name earlier pages again. */
function own(outline: readonly OutlineEntry[]): readonly OutlineEntry[] {
  const asides = indexEntries(outline);
  return asides.size === 0 ? outline : outline.filter((entry) => !asides.has(entry));
}

/** The chapters: the book's top entries, or what stands under them where the whole book is one entry. */
function chapters(outline: readonly OutlineEntry[]): readonly OutlineEntry[] {
  const top = own(outline);
  const [only] = top;
  const level = top.length === 1 && only && only.children.length > 1 ? only.children : top;
  return level.map((entry) => (entry.children.length === 0 ? entry : { ...entry, children: [] }));
}

export function contentsChoices(outline: readonly OutlineEntry[]): ContentsChoices {
  const asides = indexEntries(outline);
  const named = chapters(outline);
  const all = own(outline);
  const count = (entries: readonly OutlineEntry[]): number => entries.reduce((sum, entry) => sum + 1 + count(entry.children), 0);
  return {
    chapters: named.length > 1 && named.length < count(all),
    indexes: outline.flatMap((entry, at) => (asides.has(entry) ? [{ at, title: entry.title }] : [])),
  };
}

/** The entries `view` shows; a view the outline has not (a list of another book) shows the book's own entries. */
export function contentsOf(outline: readonly OutlineEntry[], view: ContentsView): readonly OutlineEntry[] {
  if (view.kind === 'chapters') return chapters(outline);
  const list = view.kind === 'index' ? outline[view.at] : undefined;
  return list && indexEntries(outline).has(list) ? list.children : own(outline);
}
