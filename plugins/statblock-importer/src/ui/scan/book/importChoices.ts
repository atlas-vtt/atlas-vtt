import type { BookDraft } from '../../../scanJob/book/bookDraft';
import { hasSaved } from '../../../scanJob/book/saveState';

/**
 * Whether an import asks for its options first: a book never imported whose folder is only the default, or whose chosen
 * template lacks fields (`lacks`), which a copy may take; any book whose collection was never chosen while Atlas's
 * library is there, so one imported into the vault alone before is not written as a folder of pictures again; and any
 * book whose chosen collection Atlas no longer has (`collectionGone`).
 */
export function asksOptionsFirst(draft: Pick<BookDraft, 'saved' | 'library' | 'collectionId'>, hasLibrary: boolean, lacks: boolean, collectionGone = false): boolean {
  return collectionGone || (hasLibrary && draft.collectionId === null) || (!hasSaved(draft) && (!hasLibrary || lacks));
}
