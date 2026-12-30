import { statblockName } from '../scanJobTypes';
import { fileKey, type BookDraft, type DraftStatblock, type DraftToken } from './bookDraft';
import { initials } from './initials';
import type { InitialsArt } from './initialsArt';

/**
 * Which token of a book is a statblock's: the one its art makes, the one drawn on the pages for it, or for want of both
 * one of its initials. A token that bears a statblock's name is that statblock's, so no token looks right on a map and is
 * linked to nothing. Pure.
 */

const plain = (name: string | null): string => (name ?? '').trim().toLowerCase();

/** The statblock a token drawn on the pages is for: the one it was named after when it was drawn, else the one whose name it bears; `null` for a token of its own. */
export function statblockOf(token: Pick<DraftToken, 'name' | 'statblock'>, draft: Pick<BookDraft, 'statblocks'>): DraftStatblock | null {
  const drawnFor = draft.statblocks.find(({ id }) => id === token.statblock);
  if (drawnFor) return drawnFor;
  const name = plain(token.name);
  return name === '' ? null : draft.statblocks.find((statblock) => plain(statblockName(statblock)) === name) ?? null;
}

/** The first token drawn for each statblock, by the statblock's id: as `statblockOf` tells each token's, in one pass over the statblocks. */
export function drawnTokens(draft: Pick<BookDraft, 'statblocks' | 'tokens'>): Map<string, DraftToken> {
  const drawn = new Map<string, DraftToken>();
  if (draft.tokens.length === 0) return drawn;
  const ids = new Set(draft.statblocks.map(({ id }) => id));
  const named = new Map<string, string>();
  for (const statblock of draft.statblocks) {
    const name = plain(statblockName(statblock));
    if (!named.has(name)) named.set(name, statblock.id);
  }
  for (const token of draft.tokens) {
    const name = plain(token.name);
    const id = token.statblock !== undefined && ids.has(token.statblock) ? token.statblock : name === '' ? undefined : named.get(name);
    if (id !== undefined && !drawn.has(id)) drawn.set(id, token);
  }
  return drawn;
}

/** What a token of a statblock's initials shows. */
export const initialsOf = (statblock: DraftStatblock, name: string): InitialsArt => ({ kind: 'initials', letters: initials(name), seed: statblock.id });

/** Whether an import makes a token of the initials of a statblock without art. */
export const makesInitials = (draft: Pick<BookDraft, 'initials'>): boolean => draft.initials !== false;

/** The statblocks Atlas's library holds a token of that is linked to their note, as the draft records it, by id. */
export function withToken(draft: BookDraft): ReadonlySet<string> {
  const linked = new Set(draft.library.filter(({ made }) => made.statblockPath !== null).map(({ of }) => fileKey(of)));
  const drawn = draft.tokens.flatMap((token) => (linked.has(fileKey({ kind: 'token', id: token.id })) ? statblockOf(token, draft)?.id ?? [] : []));
  return new Set([...drawn, ...draft.statblocks.flatMap(({ id }) => (linked.has(fileKey({ kind: 'art', id })) ? [id] : []))]);
}
