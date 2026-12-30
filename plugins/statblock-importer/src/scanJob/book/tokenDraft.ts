import type { BookDraft } from './bookDraft';

/**
 * A Draft that holds nothing but tokens drawn on the pages. A build that extracts no statblocks makes one of every Book
 * whose pictures the user cut, so such a Book has a Draft and was never read for its statblocks. Pure.
 */

/** No reading was laid into the Draft: one opened on a reading names its template, or holds the templates made of the Book, or what the user removed. */
export function onlyTokens(draft: BookDraft): boolean {
  return draft.templateId === null && !draft.schema && draft.statblocks.length === 0 && (draft.removed ?? []).length === 0;
}

/** The Book's reading is laid into a Draft of its own: there is one, and it holds more than tokens. */
export function holdsReading(draft: BookDraft | null): boolean {
  return draft !== null && !onlyTokens(draft);
}

/** `read`, a new Draft of what was read, with the tokens the Book had before, what imports made of them, and where they go. */
export function withTokensOf(read: BookDraft, before: BookDraft | null): BookDraft {
  if (!before) return read;
  const { templateId, createMode, statblocks, saveScope, schema } = read;
  return { ...before, templateId, createMode, statblocks, saveScope, ...(schema ? { schema } : {}) };
}
