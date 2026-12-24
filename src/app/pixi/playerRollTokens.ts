import type { TokenEntity } from '../types';
import { tokenFace, type ShownRollToken } from '../services/playerRollSource';
import type { TokenPerception } from '../vision/tokenPerception';
import { seenByPlayers } from '../perception/framePerception';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';

/** What of a view's store tells which scene it holds, and the tokens in it. */
export interface RollSceneState {
  mapPath: string | null;
  mapLoaded: boolean;
  isMapLoading: boolean;
  objects: { tokens: Record<string, TokenEntity> };
  tokenSettings?: { showNameplates?: boolean };
}

const NONE: ReadonlyMap<string, ShownRollToken> = new Map();
const NO_IDS: ReadonlySet<string> = new Set();

/**
 * The ids of the tokens a players' frame of `mapPath` shows: drawn, not hidden, and seen by `perception`.
 * Avoids building frozen roll-token faces for callers that only need membership.
 */
export function shownRollTokenIds(
  scene: RollSceneState,
  mapPath: string,
  sprites: Readonly<Record<string, object | null>>,
  perception: () => TokenPerception | undefined,
): ReadonlySet<string> {
  if (scene.mapPath !== mapPath || !scene.mapLoaded || scene.isMapLoading) return NO_IDS;
  const tokens = mapTokens(levelObjects(scene));
  const seen = seenByPlayers(tokens, perception());
  const shown = new Set<string>();
  for (const id of Object.keys(tokens)) {
    if (tokens[id] && sprites[id] && seen(id)) shown.add(id);
  }
  return shown;
}

/**
 * The tokens a players' frame of `mapPath` shows, among `tokenIds` (all without): drawn,
 * not hidden, and seen by `perception`, the frame's own (lighting with committed fog).
 * Nothing while the store holds another scene or none loaded; `perception` is asked only
 * once the scene is the one asked about.
 */
export function shownRollTokens(
  scene: RollSceneState,
  mapPath: string,
  sprites: Readonly<Record<string, object | null>>,
  perception: () => TokenPerception | undefined,
  tokenIds?: readonly string[],
): ReadonlyMap<string, ShownRollToken> {
  if (scene.mapPath !== mapPath || !scene.mapLoaded || scene.isMapLoading) return NONE;
  const tokens = mapTokens(levelObjects(scene));
  const seen = seenByPlayers(tokens, perception());
  const shown = new Map<string, ShownRollToken>();
  for (const id of tokenIds ?? Object.keys(tokens)) {
    const token = tokens[id];
    if (!token || !sprites[id] || !seen(id)) continue;
    shown.set(id, Object.freeze({
      ...tokenFace(token),
      token: { id: token.id, assetId: token.assetId, imagePath: token.imagePath, look: token.look, showRing: token.showRing, ringColor: token.ringColor },
      ...(token.showNameplate === true ? { showNameplate: true } : {}),
      mapShowsNameplates: scene.tokenSettings?.showNameplates ?? false,
    }));
  }
  return shown;
}
