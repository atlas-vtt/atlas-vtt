import type { TokenLibrary } from '../../atlas/atlasLibrary';
import { fileKey, type BookDraft, type LibraryToken, type PendingToken } from './bookDraft';

/**
 * Tokens an Import asked Atlas for and has not heard back of (`BookDraft.pending`). Each is written down before Atlas is
 * asked, so an Import a crash or reload cut off between Atlas making a token and the Draft recording it does not make the
 * token again: the next Import takes it in where the collection holds a token of its name that it did not hold before
 * (`known`) and the Draft does not record, which leaves the user's own tokens of that name alone. Pure but for `foundPending`
 * and `knownIds`, which ask Atlas.
 */

/** The Draft with `token` waiting in `collectionId`; a collection waited on already keeps what it knew before. */
export function withPending(draft: BookDraft, collectionId: string, known: readonly string[], token: PendingToken): BookDraft {
  return withPendingBatch(draft, collectionId, known, [token]);
}

/** The Draft with `added` waiting in `collectionId` recorded in one write; keeps what was known before for that collection. */
export function withPendingBatch(draft: BookDraft, collectionId: string, known: readonly string[], added: readonly PendingToken[]): BookDraft {
  if (added.length === 0) return draft;
  const before = draft.pending?.collectionId === collectionId ? draft.pending : { collectionId, known, tokens: [] };
  const replaced = new Set(added.map((each) => fileKey(each.of)));
  const tokens = [...before.tokens.filter((each) => !replaced.has(fileKey(each.of))), ...added];
  return { ...draft, pending: { ...before, tokens } };
}

/** The Draft without the pending tokens it records now, or without any (`all`: an Import wrote everything it was asked for). */
export function withoutPending(draft: BookDraft, all = false): BookDraft {
  const { pending, ...rest } = draft;
  if (!pending) return draft;
  if (all) return rest;
  const recorded = new Set(draft.library.map((token) => fileKey(token.of)));
  const tokens = pending.tokens.filter((token) => !recorded.has(fileKey(token.of)));
  if (tokens.length === pending.tokens.length) return draft;
  return tokens.length > 0 ? { ...rest, pending: { ...pending, tokens } } : rest;
}

/** The token ids the collection holds before an Import makes any there: as an Import before it knew them, else as Atlas lists them now. */
export async function knownIds(tokens: TokenLibrary, draft: BookDraft, collectionId: string): Promise<readonly string[]> {
  if (draft.pending?.collectionId === collectionId) return draft.pending.known;
  return (await tokens.list(collectionId)).map((token) => token.id);
}

/** The pending tokens Atlas made: each a token of its name in their collection, new since `known`, that the Draft does not record. */
export async function foundPending(tokens: TokenLibrary, draft: BookDraft): Promise<LibraryToken[]> {
  const { pending } = draft;
  const recorded = new Set(draft.library.map((token) => fileKey(token.of)));
  const waiting = pending?.tokens.filter((token) => !recorded.has(fileKey(token.of))) ?? [];
  if (!pending || waiting.length === 0) return [];
  // A collection Atlas no longer has holds none of them.
  const listed = await tokens.list(pending.collectionId).catch(() => []);
  const taken = new Set([...pending.known, ...draft.library.map((token) => token.tokenId)]);
  const fresh = listed.filter((token) => !taken.has(token.id));
  return waiting.flatMap((token) => {
    const at = fresh.findIndex((each) => each.name === token.made.name);
    const [made] = at < 0 ? [] : fresh.splice(at, 1);
    return made ? [{ of: token.of, tokenId: made.id, imagePath: made.imagePath, made: token.made, linked: true as const }] : [];
  });
}
