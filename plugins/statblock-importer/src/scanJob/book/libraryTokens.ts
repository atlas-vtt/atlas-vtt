import type { LibraryTokenSummary, TokenChange, TokenLibrary } from '../../atlas/atlasLibrary';
import type { TokenRing } from '../../atlas/tokenRing';
import type { Crop, LibraryToken, PendingToken, TokenMade } from './bookDraft';
import type { PlannedChosenToken, PlannedToken, TokenArt } from './bookPlan';
import { ringCrop, ringKey } from './ringCrop';

/**
 * A save's tokens in Atlas's library: a token still made from what the draft asks for is kept, one
 * the draft asks other art, another name or another note of is changed in place, and a new one is
 * made. A token keeps its id, so maps that placed it keep it, and saving again makes no second
 * token for the same statblock or square. A token stays in the collection it was made in. A token
 * the user chose from the library is used as it is.
 */

/** Atlas's library tokens by their ids, as they are now. */
export type LibraryNow = ReadonlyMap<string, LibraryTokenSummary>;

/** Atlas's library tokens plus the token ids already listed per collection (reusable by `knownIds`). */
export interface ListedLibrary {
  readonly byId: LibraryNow;
  readonly collectionIds: ReadonlyMap<string, readonly string[]>;
}

/**
 * Atlas's library tokens by their id. When `preferredCollectionId` holds every id in `wantedIds`, only
 * that collection is listed; otherwise the remaining collections are listed so moved tokens are still found.
 */
export async function listLibraryNow(
  tokens: TokenLibrary,
  preferredCollectionId: string | null = null,
  wantedIds: ReadonlySet<string> | null = null,
): Promise<ListedLibrary> {
  const collections = tokens.collections();
  const byId = new Map<string, LibraryTokenSummary>();
  const collectionIds = new Map<string, readonly string[]>();
  const add = (id: string, listed: readonly LibraryTokenSummary[]): void => {
    collectionIds.set(id, listed.map((token) => token.id));
    for (const token of listed) byId.set(token.id, token);
  };
  if (preferredCollectionId !== null && wantedIds && wantedIds.size > 0 && collections.some((each) => each.id === preferredCollectionId)) {
    add(preferredCollectionId, await tokens.list(preferredCollectionId));
    let allFound = true;
    for (const id of wantedIds) {
      if (!byId.has(id)) {
        allFound = false;
        break;
      }
    }
    if (allFound) return { byId, collectionIds };
    const rest = collections.filter((each) => each.id !== preferredCollectionId);
    const listed = await Promise.all(rest.map(async (each) => [each.id, await tokens.list(each.id)] as const));
    for (const [id, entries] of listed) add(id, entries);
    return { byId, collectionIds };
  }
  const listed = await Promise.all(collections.map(async (each) => [each.id, await tokens.list(each.id)] as const));
  for (const [id, entries] of listed) add(id, entries);
  return { byId, collectionIds };
}

/** Every token of Atlas's library by its id, listed collection by collection: a token keeps its id wherever the user moves it. */
export async function libraryNow(tokens: TokenLibrary): Promise<LibraryNow> {
  return (await listLibraryNow(tokens)).byId;
}

/** What a token's making changes in the save's record, as it happens. */
export interface TokenRecord {
  keep(token: LibraryToken): void;
  forget(token: LibraryToken): void;
  /** Resolves once the token is written down as asked for in `collectionId`, before Atlas is asked to make it (`pendingTokens`). */
  pending(token: PendingToken, collectionId: string): Promise<void>;
}

/** `planned.made` stamped with Atlas's active ring geometry when drawing a crop. */
export function madeWithRing(planned: PlannedToken, ring: TokenRing | null): TokenMade {
  return planned.art.kind === 'crop' ? { ...planned.made, ring: ringKey(ring) } : planned.made;
}

/** A square of a page drawn grown so that its circle is the ring's opening, where Atlas names its ring; other art as it is. */
export function ringedArt(tokens: TokenLibrary, art: TokenArt): TokenArt {
  const ring = tokens.ring();
  return ring && art.kind === 'crop' ? { kind: 'crop', crop: { page: art.crop.page, rect: ringCrop(art.crop.rect, ring) } } : art;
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

export type PlannedTokenWork =
  | { readonly kind: 'unchanged'; readonly planned: PlannedToken; readonly token: LibraryToken }
  | { readonly kind: 'mark-tagged'; readonly planned: PlannedToken; readonly token: LibraryToken }
  | {
    readonly kind: 'update';
    readonly planned: PlannedToken;
    readonly before: LibraryToken;
    readonly targetMade: TokenMade;
    readonly artChanged: boolean;
    readonly name: string | undefined;
    readonly statblockPath: string | null;
    readonly tags: readonly string[] | undefined;
    readonly tagging: boolean;
  }
  | { readonly kind: 'create'; readonly planned: PlannedToken; readonly targetMade: TokenMade };

/** Pure classification of what a save must do for `planned` given the draft's record and Atlas's current tokens. */
export function classifyPlannedToken(
  tokens: TokenLibrary,
  planned: PlannedToken,
  tied: LibraryToken | undefined,
  now: LibraryNow | null,
  tag: string | null = null,
): PlannedTokenWork {
  const targetMade = madeWithRing(planned, tokens.ring());
  const owned = tied && !tied.chosen ? tied : undefined;
  const before = owned && (now === null || now.has(owned.tokenId)) ? owned : undefined;
  if (!before) return { kind: 'create', planned, targetMade };
  const listed = now?.get(before.tokenId);
  const tagging = tag !== null && !before.tagged && Boolean(listed?.tags);
  const tags = tagging ? withBookTag(listed, tag) : undefined;
  const nameChanged = targetMade.name !== before.made.name;
  const statblockPath = planned.statblockPath !== null && planned.statblockPath !== before.made.statblockPath ? planned.statblockPath : null;
  // Legacy records written before `ring` was kept leave `before.made.ring` undefined and stay unchanged until edited.
  const ringChanged = before.made.ring !== undefined && before.made.ring !== targetMade.ring;
  const artChanged = targetMade.art !== before.made.art || ringChanged;
  if (!nameChanged && statblockPath === null && !artChanged && !tags) {
    if (!tagging) return { kind: 'unchanged', planned, token: before };
    return {
      kind: 'mark-tagged',
      planned,
      token: { of: planned.of, tokenId: before.tokenId, imagePath: before.imagePath, made: before.made, ...(before.linked ? { linked: true } : {}), tagged: true },
    };
  }
  return { kind: 'update', planned, before, targetMade, artChanged, name: nameChanged ? planned.name : undefined, statblockPath, tags, tagging };
}

/** Whether a chosen library token already has its link recorded and needs no Atlas call. */
export function isChosenUnchanged(planned: PlannedChosenToken, before: LibraryToken | undefined): boolean {
  if (before?.tokenId !== planned.tokenId) return false;
  return planned.statblockPath === null || planned.statblockPath === before.made.statblockPath;
}

/** Applies a classified `'create'` or `'update'` token step, drawing art only when needed; `pendingRecorded` skips per-token pending flush. */
export async function applyPlannedToken(
  tokens: TokenLibrary,
  work: Extract<PlannedTokenWork, { readonly kind: 'create' | 'update' }>,
  framed: (art: TokenArt) => Promise<ArrayBuffer>,
  record: TokenRecord,
  tag: string | null = null,
  pendingRecorded = false,
): Promise<LibraryToken> {
  const picture = (): Promise<ArrayBuffer> => framed(ringedArt(tokens, work.planned.art));
  if (work.kind === 'update') {
    const change: TokenChange = {
      ...(work.name !== undefined ? { name: work.name } : {}),
      ...(work.statblockPath !== null ? { statblockPath: work.statblockPath } : {}),
      ...(work.artChanged ? { image: await picture() } : {}),
      ...(work.tags ? { tags: work.tags } : {}),
    };
    const updated = await tokens.update(work.before.tokenId, change);
    if (updated) {
      const token: LibraryToken = {
        of: work.planned.of,
        tokenId: updated.id,
        imagePath: updated.imagePath,
        made: work.targetMade,
        ...(work.before.linked ? { linked: true } : {}),
        ...(work.before.tagged || work.tagging ? { tagged: true } : {}),
      };
      record.keep(token);
      return token;
    }
    // The user deleted the token in Atlas between listing and updating: a new one takes its place.
  }
  if (!pendingRecorded) await record.pending({ of: work.planned.of, made: work.targetMade }, work.planned.collectionId);
  const created = await tokens.create({
    collectionId: work.planned.collectionId,
    name: work.planned.name,
    image: await picture(),
    ...(work.planned.statblockPath !== null ? { statblockPath: work.planned.statblockPath } : {}),
    ...(tag !== null ? { tags: [tag] } : {}),
  });
  const token: LibraryToken = { of: work.planned.of, tokenId: created.id, imagePath: created.imagePath, made: work.targetMade, ...(tag !== null ? { tagged: true } : {}) };
  record.keep(token);
  return token;
}

/**
 * The token `planned` asks for: the one `before` ties it to, changed where it lies, while Atlas still has it (`now`, where
 * the save looked); else a new one in the planned collection. A token made is tagged with the book's name (`tag`); one
 * made before that, the first time it is saved again where Atlas lists its tags, keeps its tags and gets the book's.
 */
export async function ensureToken(
  tokens: TokenLibrary,
  planned: PlannedToken,
  tied: LibraryToken | undefined,
  framed: (art: TokenArt) => Promise<ArrayBuffer>,
  record: TokenRecord,
  now: LibraryNow | null,
  tag: string | null = null,
): Promise<LibraryToken> {
  const work = classifyPlannedToken(tokens, planned, tied, now, tag);
  if (work.kind === 'unchanged') return work.token;
  if (work.kind === 'mark-tagged') {
    record.keep(work.token);
    return work.token;
  }
  return applyPlannedToken(tokens, work, framed, record, tag);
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
