import { COLLECTION_FOLDER, type CollectionLookup } from '../../../gameSystems/mapRules';
import type { ResourceDefinition } from '../../../resources/resourceTypes';
import type { ShownRollToken } from '../../../services/playerRollSource';
import type { TokenEntity } from '../../../types';
import { playable, type PlayerTokenSource, type SceneState } from '../atlasView.ts';
import type { BookCharacter } from '../../protocol/index.ts';
import type { TokenRules } from '../tokenUI.ts';
import { NO_COLLECTION } from './bookStore.ts';

/** The shared scene as the players' books read it. */
export interface BookScene {
  readonly mapPath: string;
  /** The collection the scene belongs to; `NO_COLLECTION` for a scene outside every collection. */
  readonly collection: string;
  readonly tokens: Readonly<Record<string, TokenEntity>>;
  /** The collection's resource definitions; none while they cannot be read, and then no resource is on a sheet. */
  readonly resources: readonly ResourceDefinition[];
  /** The tokens among these the players' frame shows now: not hidden, seen, not under fog. */
  shown(tokenIds: readonly string[]): ReadonlyMap<string, ShownRollToken>;
  /** The GM id of a token by the id players know it by in the list of `scene` (the shared scene's id), while that list is the last they were sent. */
  listedToken(scene: string, alias: string): string | undefined;
  /** The id players know a token of the scene by, the same on every floor. */
  playersId?(tokenId: string): string;
}

/** What a sheet says of the token it is read from (`BookCharacter.token`): the id players know it by while their frame shows it, else none. */
export function tokenForPlayers(scene: BookScene | null, tokenId: string): Pick<BookCharacter, 'token'> {
  if (scene === null || scene.tokens[tokenId] === undefined || !scene.shown([tokenId]).has(tokenId)) return { token: null };
  return scene.playersId === undefined ? {} : { token: scene.playersId(tokenId) };
}

/**
 * The collection of a map: the one Atlas's index names, `NO_COLLECTION` for a map outside every
 * collection's folder, and null for a map in a collection the index does not know (yet): its books
 * must not be looked for under another name meanwhile.
 */
function collectionOf(collections: CollectionLookup | null, mapPath: string): string | null {
  const known = collections?.getCollectionForMap(mapPath) ?? null;
  if (known !== null) return known;
  return COLLECTION_FOLDER.test(mapPath) ? null : NO_COLLECTION;
}

/**
 * The scene of a shared tab for the books: its store's state, its renderer as the players' token
 * source, the definitions its tokens are drawn by and where its collection is looked up. Null while
 * the scene loads, the tab has no renderer or its collection is not known yet: the books then stay
 * as they were.
 */
export function bookSceneOf(
  state: SceneState, source: PlayerTokenSource | null, rules: TokenRules | null, collections: CollectionLookup | null, { listedToken, playersId }: Pick<BookScene, 'listedToken' | 'playersId'>,
): BookScene | null {
  const { mapPath } = state;
  if (!playable(state) || mapPath === null || source === null) return null;
  const collection = collectionOf(collections, mapPath);
  if (collection === null) return null;
  return {
    mapPath,
    collection,
    tokens: state.objects.tokens,
    resources: rules?.resources ?? [],
    shown: (tokenIds) => (tokenIds.length === 0 ? new Map() : source.playerRollTokens(mapPath, tokenIds)),
    listedToken,
    ...(playersId !== undefined && { playersId }),
  };
}
