import type { BookAsset, CollectionPlace } from './bookTypes';

/** The library's collections and its default one, as books are placed against them. */
export interface PlacementContext {
  readonly collections: readonly CollectionPlace[];
  readonly defaultId: string;
}

/**
 * The collection a book stored for `stored` belongs to now: the one with its uid (a renamed folder keeps it), else the
 * one with its id (a uid given since, as an export does), else the default collection, so no book is ever lost with
 * its collection's folder.
 */
export function placeOf(stored: Pick<BookAsset, 'collection' | 'collectionUid'>, context: PlacementContext): CollectionPlace {
  const byUid = stored.collectionUid === null ? undefined : context.collections.find((each) => each.uid === stored.collectionUid);
  const byId = context.collections.find((each) => each.id === stored.collection);
  const fallback = context.collections.find((each) => each.id === context.defaultId) ?? { id: context.defaultId, uid: null };
  return byUid ?? byId ?? fallback;
}

/**
 * Where a provider's book goes: the collection it names where the library has it; where it names none, or none the
 * library holds (a renamed collection's old id), the book stays where it is, or goes to the default collection when new.
 */
export function placeRequested(requestedId: string | null, existing: BookAsset | undefined, context: PlacementContext): CollectionPlace {
  const requested = requestedId === null ? undefined : context.collections.find((each) => each.id === requestedId);
  if (requested) return requested;
  return existing ? placeOf(existing, context) : placeOf({ collection: context.defaultId, collectionUid: null }, context);
}
