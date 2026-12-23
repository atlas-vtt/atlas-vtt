import type { Found, Searchable } from './sideSearch';

/**
 * The contents list's chapters, folded: an entry with entries under it is open or closed, and a closed one hides all
 * below it. The entries the reader opened by hand are kept in the book's reader record (`contentsOpen`), by their keys;
 * the entry the reader is at and the entries above it stand open besides, unless closed by hand while the reader is
 * there.
 */

/** The most entries a record keeps open, and the longest key it keeps: an outline's worth, never a file's. */
const OPEN_MAX = 2000;
const KEY_MAX = 1000;

/** An entry of the outline that can be folded, by its key. */
export interface Keyed {
  readonly key: string;
}

/** A row the folded list shows: whether its entry has entries under it (`parent`), and whether they show (`open`). */
export interface FoldedRow<T> extends Found<T> {
  readonly parent: boolean;
  readonly open: boolean;
}

/** The keys of the entries open by hand, read from a record's file as untrusted data; `null` where there are none. */
export function openEntriesOf(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) return null;
  const keys = [...new Set(value.filter((key): key is string => typeof key === 'string' && key !== '' && key.length <= KEY_MAX))].slice(-OPEN_MAX);
  return keys.length > 0 ? keys : null;
}

/** `open` with `key` opened or closed; the same list where that changes nothing. The latest opened are the ones kept. */
export function withOpenEntry(open: readonly string[], key: string, opened: boolean): readonly string[] {
  if (key === '' || key.length > KEY_MAX || open.includes(key) === opened) return open;
  return opened ? [...open, key].slice(-OPEN_MAX) : open.filter((each) => each !== key);
}

/** The keys of the entries that have entries under them. */
export function parentKeys<T extends Keyed>(entries: readonly Searchable<T>[]): ReadonlySet<string> {
  const parents = new Set<string>();
  entries.forEach((entry, at) => {
    if ((entries[at + 1]?.depth ?? -1) > entry.depth) parents.add(entry.item.key);
  });
  return parents;
}

/** The keys of the entries above the one at `key`, outermost first; none where it is a top entry or not found. */
export function chainOf<T extends Keyed>(entries: readonly Searchable<T>[], key: string | null): readonly string[] {
  if (key === null) return [];
  const above: string[] = [];
  for (const entry of entries) {
    above.length = entry.depth;
    if (entry.item.key === key) return above;
    above.push(entry.item.key);
  }
  return [];
}

/** The rows of the outline as its folds leave them: each entry whose entries above are all open. */
export function foldedOutline<T extends Keyed>(entries: readonly Searchable<T>[], parents: ReadonlySet<string>, isOpen: (key: string) => boolean): FoldedRow<T>[] {
  const rows: FoldedRow<T>[] = [];
  let hiddenBelow = Infinity;
  for (const { item, depth } of entries) {
    if (depth > hiddenBelow) continue;
    hiddenBelow = Infinity;
    const parent = parents.has(item.key);
    const open = parent && isOpen(item.key);
    rows.push({ item, depth, match: true, parent, open });
    if (parent && !open) hiddenBelow = depth;
  }
  return rows;
}

/** What a search shows, every entry open: what it finds is shown wherever it stands. */
export function searchedRows<T extends Keyed>(found: readonly Found<T>[], parents: ReadonlySet<string>): FoldedRow<T>[] {
  return found.map((row) => ({ ...row, parent: parents.has(row.item.key), open: true }));
}

/** The row that stands for the entry at `key`: its own, or where it is folded away, that of the nearest entry above it shown. */
export function shownFor<T extends Keyed>(rows: readonly FoldedRow<T>[], key: string | null, chain: readonly string[]): number {
  if (key === null) return -1;
  for (const each of [key, ...[...chain].reverse()]) {
    const at = rows.findIndex((row) => row.item.key === each);
    if (at >= 0) return at;
  }
  return -1;
}
