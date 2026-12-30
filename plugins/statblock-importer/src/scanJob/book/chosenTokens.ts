import type { LibraryNow } from './libraryTokens';
import type { BookDraft, DraftArt } from './bookDraft';
import { waitingFor } from './importList';

/**
 * Tokens of Atlas's library chosen as a statblock's art. The token is in the user's collection already, so an import
 * makes none of it: the note names its picture, which Atlas draws with the token's look, and the token is linked to the
 * note where it belongs to no other. Nothing else of it is changed. Pure.
 */

export interface ChosenToken {
  readonly id: string;
  /** It is linked to no note the vault holds, so a statblock that shows it may have it. */
  readonly free: boolean;
}

/** The library's tokens by the picture Atlas keeps of each, which several may share. */
export function tokensByPicture(now: LibraryNow | null, holds: (path: string) => boolean): ReadonlyMap<string, readonly ChosenToken[]> {
  const tokens = new Map<string, ChosenToken[]>();
  for (const { id, imagePath, statblockPath } of now?.values() ?? []) {
    const token = { id, free: statblockPath === null || !holds(statblockPath) };
    const others = tokens.get(imagePath);
    if (others) others.push(token);
    else tokens.set(imagePath, [token]);
  }
  return tokens;
}

/** The token whose picture is the art: the one chosen, else the only one that shows it. Of several nobody told apart none is linked. */
export function tokenShown(art: Extract<DraftArt, { readonly kind: 'vault' }>, byPicture: ReadonlyMap<string, readonly ChosenToken[]>): ChosenToken | null {
  const tokens = byPicture.get(art.path) ?? [];
  const [first] = tokens;
  return tokens.find(({ id }) => id === art.token) ?? (first && tokens.length > 1 ? { ...first, free: false } : first ?? null);
}

/** Whether an import takes a statblock whose art is a picture of the vault, which any collection may hold the token of. */
export const mayShowTokens = (draft: BookDraft): boolean => waitingFor(draft, draft.saveScope).statblocks.some(({ art }) => art?.kind === 'vault');
