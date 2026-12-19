import type { LibraryTokenSummary, TokenChange, TokenLibrary } from '../../atlas/atlasLibrary';
import type { Crop, LibraryToken, PendingToken, TokenMade } from './bookDraft';
import type { PlannedChosenToken, PlannedToken, TokenArt } from './bookPlan';
import { ringCrop } from './ringCrop';

/**
 * A save's tokens in Atlas's library: a token still made from what the draft asks for is kept, one
 * the draft asks other art, another name or another note of is changed in place, and a new one is
 * made. A token keeps its id, so maps that placed it keep it, and saving again makes no second
 * token for the same statblock or square. A token stays in the collection it was made in. A token
 * the user chose from the library is used as it is.
 */

/** Atlas's library tokens by their ids, as they are now. */
export type LibraryNow = ReadonlyMap<string, LibraryTokenSummary>;

/** Every token of Atlas's library by its id, listed collection by collection: a token keeps its id wherever the user moves it. */
export async function libraryNow(tokens: TokenLibrary): Promise<LibraryNow> {
  const listed = await Promise.all(tokens.collections().map((collection) => tokens.list(collection.id)));
  return new Map(listed.flat().map((token) => [token.id, token]));
}

/** What a token's making changes in the save's record, as it happens. */
export interface TokenRecord {
  keep(token: LibraryToken): void;
  forget(token: LibraryToken): void;
  /** Resolves once the token is written down as asked for in `collectionId`, before Atlas is asked to make it (`pendingTokens`). */
  pending(token: PendingToken, collectionId: string): Promise<void>;
}

/** The parts of `planned` that differ from what the token was made from; the picture is drawn only where the art differs. */
async function changeOf(made: TokenMade, planned: PlannedToken, picture: (art: TokenArt) => Promise<ArrayBuffer>): Promise<TokenChange | null> {
  const name = planned.name !== made.name;
  const statblockPath = planned.statblockPath !== null && planned.statblockPath !== made.statblockPath ? planned.statblockPath : null;
  const art = planned.made.art !== made.art;
  if (!name && statblockPath === null && !art) return null;
  return {
    ...(name ? { name: planned.name } : {}),
    ...(statblockPath !== null ? { statblockPath } : {}),
    ...(art ? { image: await picture(planned.art) } : {}),
  };
}

/** A square of a page drawn grown so that its circle is the ring's opening, where Atlas names its ring; other art as it is. */
function ringed(tokens: TokenLibrary, art: TokenArt): TokenArt {
  return tokens.ring && art.kind === 'crop' ? { kind: 'crop', crop: { page: art.crop.page, rect: ringCrop(art.crop.rect, tokens.ring) } } : art;
}

/** Draws art as a picture: a square of the book's pages (`picture`), or a picture of the vault (`vaultPicture`). */
export function artDrawer(picture: (crop: Crop) => Promise<ArrayBuffer>, vaultPicture: (path: string) => Promise<ArrayBuffer>): (art: TokenArt) => Promise<ArrayBuffer> {
  return (art) => (art.kind === 'crop' ? picture(art.crop) : vaultPicture(art.path));
}


/**
 * The tags a token made before the book's tag was given keeps, with the book's tag: where Atlas lists the token's tags
 * and it lacks it. `undefined`: none to hand over.
 */
function withBookTag(listed: LibraryTokenSummary | undefined, tag: string | null): readonly string[] | undefined {
  if (tag === null || !listed?.tags || listed.tags.some((each) => each.trim().toLowerCase() === tag.trim().toLowerCase())) return undefined;
  return [...listed.tags, tag];
}

/**
 * The token `planned` asks for: the one `before` ties it to, changed where it lies, while Atlas still has it (`now`, where
 * the save looked); else a new one in the planned collection. A token made is tagged with the book's name (`tag`); one
 * made before that, the first time it is saved again where Atlas lists its tags, keeps its tags and gets the book's.
 */
export async function ensureToken(tokens: TokenLibrary, planned: PlannedToken, tied: LibraryToken | undefined, framed: (art: TokenArt) => Promise<ArrayBuffer>, record: TokenRecord, now: LibraryNow | null, tag: string | null = null): Promise<LibraryToken> {
  const picture = (art: TokenArt): Promise<ArrayBuffer> => framed(ringed(tokens, art));
  const before = tied && (now === null || now.has(tied.tokenId)) ? tied : undefined;
  if (before) {
    const listed = now?.get(before.tokenId);
    const tagging = tag !== null && !before.tagged && Boolean(listed?.tags);
    const tags = tagging ? withBookTag(listed, tag) : undefined;
    const change = await changeOf(before.made, planned, picture);
    const asked = tags ? { ...change, tags } : change;
    const kept = (made: { readonly id: string; readonly imagePath: string }): LibraryToken => {
      const token: LibraryToken = { of: planned.of, tokenId: made.id, imagePath: made.imagePath, made: planned.made, ...(before.linked ? { linked: true } : {}), ...(before.tagged || tagging ? { tagged: true } : {}) };
      record.keep(token);
      return token;
    };
    if (!asked) return tagging ? kept({ id: before.tokenId, imagePath: before.imagePath }) : before;
    const updated = await tokens.update(before.tokenId, asked);
    if (updated) return kept(updated);
    // The user deleted the token in Atlas: a new one takes its place.
  }
  await record.pending({ of: planned.of, made: planned.made }, planned.collectionId);
  const created = await tokens.create({
    collectionId: planned.collectionId,
    name: planned.name,
    image: await picture(planned.art),
    ...(planned.statblockPath !== null ? { statblockPath: planned.statblockPath } : {}),
    ...(tag !== null ? { tags: [tag] } : {}),
  });
  const token: LibraryToken = { of: planned.of, tokenId: created.id, imagePath: created.imagePath, made: planned.made, ...(tag !== null ? { tagged: true } : {}) };
  record.keep(token);
  return token;
}

/**
 * A token the user chose from the library as a statblock's art: none is made, and only its link to
 * the statblock's note is set, where it linked no note and a save has not set it yet. The token the
 * book made for the statblock before goes. Rejects where Atlas has no such token any more, so the
 * note keeps the picture it names.
 */
export async function linkChosenToken(tokens: TokenLibrary, planned: PlannedChosenToken, before: LibraryToken | undefined, record: TokenRecord): Promise<LibraryToken> {
  const same = before?.tokenId === planned.tokenId;
  const linked = same ? before.made.statblockPath : null;
  let { imagePath } = planned;
  if (planned.statblockPath !== null && planned.statblockPath !== linked) {
    const updated = await tokens.update(planned.tokenId, { statblockPath: planned.statblockPath });
    if (!updated) throw new Error('Atlas has no such token any more.');
    imagePath = updated.imagePath;
  }
  if (before && !same && !before.chosen) await tokens.remove([before.tokenId]);
  const token: LibraryToken = { of: planned.of, tokenId: planned.tokenId, imagePath, made: planned.made, chosen: true };
  record.keep(token);
  return token;
}
