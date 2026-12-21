/**
 * Book providers whose plugin changed its id, by their former id. The books file keeps a provider's id on every book
 * (`booksFile.ts`), and a plugin registers under the id it has (`books.setProvider`), so each side reads the former id
 * as the new one: books recorded before keep their provider, and are written under the new id with the next change.
 */
export const RENAMED_BOOK_PROVIDERS: ReadonlyMap<string, string> = new Map([
  // The companion plugin, listed as Atlas Books in Obsidian's community plugins.
  ['atlas-statblock-importer', 'atlas-books'],
]);

/** The id a provider has now. */
export const currentProviderId = (id: string): string => RENAMED_BOOK_PROVIDERS.get(id) ?? id;
