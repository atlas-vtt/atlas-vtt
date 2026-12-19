/** An entry of a book's outline as far as its place goes: its name among the entries, and the page it leads to. */
export interface OutlinePlace {
  readonly key: string;
  /** Zero-based; `null` for an entry that leads nowhere. */
  readonly page: number | null;
}

/**
 * The entry of the outline a reader is at while `shown` are the pages in view; `null` before the book's first entry.
 *
 * The entry just pressed (`pressed`), while its page is among those shown: on either page of two, and among several
 * entries of one page. Else the first entry that begins on the pages shown: the one on the earliest of them, and of
 * several on that page the first in the outline, which is the outermost. Else the section the pages lie in: the entry
 * that begins last before them, and of several on that page the last in the outline, which is the one that runs on.
 */
export function currentEntry(entries: readonly OutlinePlace[], shown: readonly number[], pressed: string | null): string | null {
  if (shown.length === 0) return null;
  const first = Math.min(...shown);
  let begins: { readonly key: string; readonly page: number } | null = null;
  let before: { readonly key: string; readonly page: number } | null = null;
  for (const { key, page } of entries) {
    if (page === null) continue;
    if (shown.includes(page)) {
      if (key === pressed) return key;
      if (!begins || page < begins.page) begins = { key, page };
    } else if (page < first && (!before || page >= before.page)) before = { key, page };
  }
  return (begins ?? before)?.key ?? null;
}
