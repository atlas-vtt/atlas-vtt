import type { OutlineEntry } from '../source/pdfTypes';
import { indexEntries } from './outlineIndexes';

/**
 * What the contents list shows: the book's own entries (`all`), its chapters alone, one of the outline's lists that
 * name earlier pages again (`indexEntries`), `at` its place among the outline's top entries, or page thumbnails (`pages`).
 */
export type ContentsView =
  | { readonly kind: 'all' }
  | { readonly kind: 'chapters' }
  | { readonly kind: 'index'; readonly at: number }
  | { readonly kind: 'pages' };

export const ALL_CONTENTS: ContentsView = { kind: 'all' };
export const PAGES_CONTENTS: ContentsView = { kind: 'pages' };

export interface ContentsChoices {
  /** The book has a PDF outline to show beside page thumbnails. */
  readonly outline: boolean;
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
    outline: outline.length > 0,
    chapters: named.length > 1 && named.length < count(all),
    indexes: outline.flatMap((entry, at) => (asides.has(entry) ? [{ at, title: entry.title }] : [])),
  };
}

/** The view valid for `outline`: page thumbnails where there is no outline, else `view` or `ALL_CONTENTS` when out of range. */
export function resolveContentsView(outline: readonly OutlineEntry[], view: ContentsView | null): ContentsView {
  if (outline.length === 0) return PAGES_CONTENTS;
  if (!view || view.kind === 'all') return ALL_CONTENTS;
  if (view.kind === 'pages') return PAGES_CONTENTS;
  if (view.kind === 'chapters') return contentsChoices(outline).chapters ? view : ALL_CONTENTS;
  const list = outline[view.at];
  return list && indexEntries(outline).has(list) ? view : ALL_CONTENTS;
}

/** The entries `view` shows; a view the outline has not (a list of another book) shows the book's own entries. */
export function contentsOf(outline: readonly OutlineEntry[], view: ContentsView): readonly OutlineEntry[] {
  if (view.kind === 'pages') return [];
  if (view.kind === 'chapters') return chapters(outline);
  const list = view.kind === 'index' ? outline[view.at] : undefined;
  return list && indexEntries(outline).has(list) ? list.children : own(outline);
}
