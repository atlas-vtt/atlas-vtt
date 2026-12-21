import type { BookDraft } from '../scanJob/book/bookDraft';
import type { CollectionSummary, TokenLibrary } from '../atlas/atlasLibrary';

/**
 * The collection the tokens go into: the one chosen last; else, for a book read for one of Atlas's game systems
 * (`systemId`), Atlas's default where it is of that system, else the first that is; else Atlas's default, else the
 * first; `null` with none.
 */
export function chosenOf(draft: Pick<BookDraft, 'collectionId'>, collections: readonly CollectionSummary[], tokens: Pick<TokenLibrary, 'defaultCollection'>, systemId: string | null): string | null {
  const has = (id: string | null): id is string => id !== null && collections.some((collection) => collection.id === id);
  if (has(draft.collectionId)) return draft.collectionId;
  let fallback: string | null = null;
  try {
    fallback = tokens.defaultCollection();
  } catch {
    // Atlas's default is a convenience: the first collection stands in.
  }
  const ofSystem = systemId === null ? [] : collections.filter((collection) => collection.systemId === systemId);
  if (ofSystem.length > 0) return ofSystem.find((collection) => collection.id === fallback)?.id ?? ofSystem[0]?.id ?? null;
  return has(fallback) ? fallback : collections[0]?.id ?? null;
}

/** The collection a Book read for `systemId` imports into, as `chosenOf` picks it; `null` without Atlas's library or where it cannot list it. */
export function importCollection(tokens: Pick<TokenLibrary, 'collections' | 'defaultCollection'> | null, collectionId: string | null, systemId: string | null): CollectionSummary | null {
  if (!tokens) return null;
  try {
    const collections = tokens.collections();
    const id = chosenOf({ collectionId }, collections, tokens, systemId);
    return collections.find((collection) => collection.id === id) ?? null;
  } catch {
    return null;
  }
}
