/** An entry of a book's outline as far as its place goes: its name among the entries, and the page it leads to. */
export interface OutlinePlace {
  readonly key: string;
  /** Zero-based; `null` for an entry that leads nowhere. */
  readonly page: number | null;
  /** It stands in a list that names earlier pages again (`indexEntries`): a way into the book, no place in it. */
  readonly aside?: boolean;
}

/**
 * The entry of the outline a reader is at while `shown` are the pages in view; `null` before the book's first entry.
 *
 * The entry just pressed (`pressed`), while its page is among those shown: on either page of two, and among several
 * entries of one page. Else, among the entries that are places in the book (not `aside`), the first that begins on the
 * pages shown: the one on the earliest of them, and of several on that page the first in the outline, which is the
 * outermost. Else the section the pages lie in: the entry that begins last before them, and of several on that page
 * the last in the outline, which is the one that runs on.
 */
export function currentEntry(entries: readonly OutlinePlace[], shown: readonly number[], pressed: string | null): string | null {
  if (shown.length === 0) return null;
  const first = Math.min(...shown);
  let begins: { readonly key: string; readonly page: number } | null = null;
  let before: { readonly key: string; readonly page: number } | null = null;
  for (const { key, page, aside } of entries) {
    if (page === null) continue;
    if (shown.includes(page) && key === pressed) return key;
    if (aside) continue;
    if (shown.includes(page)) {
      if (!begins || page < begins.page) begins = { key, page };
    } else if (page < first && (!before || page >= before.page)) before = { key, page };
  }
  return (begins ?? before)?.key ?? null;
}
