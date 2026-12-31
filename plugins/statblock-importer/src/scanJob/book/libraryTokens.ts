import type { LibraryTokenSummary, TokenChange, TokenLibrary, WholeArt } from '../../atlas/atlasLibrary';
import type { TokenRing } from '../../atlas/tokenRing';
import type { Crop, LibraryToken, PendingToken, TokenMade } from './bookDraft';
import type { InitialsArt } from './initialsArt';
import type { PlannedToken, TokenArt } from './bookPlan';
import { ringCrop, ringKey } from './ringCrop';

/**
 * A save's tokens in Atlas's library: a token still made from what the draft asks for is kept, one
 * the draft asks other art, another name or another note of is changed in place, and a new one is
 * made. A token keeps its id, so maps that placed it keep it, and saving again makes no second
 * token for the same statblock or square. A token stays in the collection it was made in.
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
  /** Resolves once the token is written down as asked for in `collectionId`, before Atlas is asked to make it (`pendingTokens`). */
  pending(token: PendingToken, collectionId: string): Promise<void>;
}

/** `planned.made` stamped with Atlas's active ring geometry when drawing a crop or initials. */
export function madeWithRing(planned: PlannedToken, ring: TokenRing | null): TokenMade {
  return planned.art.kind !== 'vault' ? { ...planned.made, ring: ringKey(ring) } : planned.made;
}

/** A token's art as Atlas takes it: its square, and where it was cut out of its page the whole figure. */
export interface TokenPicture {
  readonly image: ArrayBuffer;
  readonly whole?: WholeArt;
}

/** The figure cut out of a square for a token in `ring`, its square `side` pixels wide; `null` where none was found. */
export type CutTokenArt = (crop: Crop, ring: TokenRing | null, side: number) => Promise<TokenPicture | null>;

/** Art as it is drawn for Atlas's ring, where Atlas names it: a square of a page grown so that its circle is the ring's opening, initials centred in that. A square to be cut out stays as framed: its figure is cut from more of the page. */
export function ringedArt(tokens: TokenLibrary, art: TokenArt): TokenArt {
  const ring = tokens.ring();
  if (ring && art.kind === 'initials') return { ...art, opening: ring.opening };
  return ring && art.kind === 'crop' && !art.crop.cut ? { kind: 'crop', crop: { page: art.crop.page, rect: ringCrop(art.crop.rect, ring) } } : art;
}

/** Draws art as a picture: a square of the book's pages (`picture`), a picture of the vault (`vaultPicture`) or initials. */
export function artDrawer(picture: (crop: Crop) => Promise<TokenPicture>, vaultPicture: (path: string) => Promise<ArrayBuffer>, initials: (art: InitialsArt) => Promise<ArrayBuffer>): (art: TokenArt) => Promise<TokenPicture> {
  return async (art) => {
    switch (art.kind) {
      case 'crop': return picture(art.crop);
      case 'vault': return { image: await vaultPicture(art.path) };
      case 'initials': return { image: await initials(art) };
    }
  };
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
  /** `key`: what Atlas keeps with the token made, by which an import after one cut off knows it again (`pendingTokens`). */
  | { readonly kind: 'create'; readonly planned: PlannedToken; readonly targetMade: TokenMade; readonly key: string };

/** Classification of what a save must do for `planned` given the draft's record and Atlas's current tokens; `holds`: whether the vault has the file at a path. */
export function classifyPlannedToken(
  tokens: TokenLibrary,
  planned: PlannedToken,
  tied: LibraryToken | undefined,
  now: LibraryNow | null,
  tag: string | null = null,
  holds: (path: string) => boolean = () => true,
): PlannedTokenWork {
  const madeNow = madeWithRing(planned, tokens.ring());
  const listed = tied && now?.get(tied.tokenId);
  // Its picture may lie elsewhere by now, moved with it or by itself.
  const before = tied && (now === null || listed) ? (listed && listed.imagePath !== tied.imagePath ? { ...tied, imagePath: listed.imagePath } : tied) : undefined;
  if (!before) return { kind: 'create', planned, targetMade: madeNow, key: crypto.randomUUID() };
  const tagging = tag !== null && !before.tagged && Boolean(listed?.tags);
  const tags = tagging ? withBookTag(listed, tag) : undefined;
  // Atlas takes no link away: a token whose statblock has no note keeps the one it has.
  const targetMade = { ...madeNow, statblockPath: madeNow.statblockPath ?? before.made.statblockPath };
  const nameChanged = targetMade.name !== before.made.name;
  const statblockPath = planned.statblockPath !== null && planned.statblockPath !== before.made.statblockPath ? planned.statblockPath : null;
  // Legacy records written before `ring` was kept leave `before.made.ring` undefined and stay unchanged until edited.
  const ringChanged = before.made.ring !== undefined && before.made.ring !== targetMade.ring;
  const artChanged = targetMade.art !== before.made.art || ringChanged || (planned.again === true && !holds(before.imagePath));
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

/** Applies a classified `'create'` or `'update'` token step, drawing art only when needed; `pendingRecorded` skips per-token pending flush. */
export async function applyPlannedToken(
  tokens: TokenLibrary,
  work: Extract<PlannedTokenWork, { readonly kind: 'create' | 'update' }>,
  framed: (art: TokenArt) => Promise<TokenPicture>,
  record: TokenRecord,
  tag: string | null = null,
  pendingRecorded = false,
): Promise<LibraryToken> {
  const picture = (): Promise<TokenPicture> => framed(ringedArt(tokens, work.planned.art));
  if (work.kind === 'update') {
    const change: TokenChange = {
      ...(work.name !== undefined ? { name: work.name } : {}),
      ...(work.statblockPath !== null ? { statblockPath: work.statblockPath } : {}),
      ...(work.artChanged ? await picture() : {}),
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
  const key = work.kind === 'create' ? work.key : crypto.randomUUID();
  if (!pendingRecorded) await record.pending({ of: work.planned.of, made: work.targetMade, key }, work.planned.collectionId);
  const created = await tokens.create({
    collectionId: work.planned.collectionId,
    name: work.planned.name,
    key,
    ...(await picture()),
    ...(work.planned.statblockPath !== null ? { statblockPath: work.planned.statblockPath } : {}),
    ...(tag !== null ? { tags: [tag] } : {}),
  });
  const token: LibraryToken = { of: work.planned.of, tokenId: created.id, imagePath: created.imagePath, made: work.targetMade, ...(tag !== null ? { tagged: true } : {}) };
  record.keep(token);
  return token;
}
