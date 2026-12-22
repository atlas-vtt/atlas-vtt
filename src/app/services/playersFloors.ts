import { fogSparesToken } from '../characters/partyTokens';
import { firstLevelId, hasLevels, levelById, onLevel, type SceneLevels } from '../levels/sceneLevels';
import type { TokenEntity } from '../types';
import type { SceneLevel } from '../types/sceneLevelTypes';
import { isRecord } from '../utils/guards';

/** What of a scene decides which of its levels players may know: its saved state, or the store's. */
export interface FloorsScene {
  readonly levels?: SceneLevels;
  readonly objects?: unknown;
}

/**
 * Which players may know a level of a scene with several, so that their pages may open or show it.
 * `open`: all of them. `explored`: only who remembers exploring it. `shut`: none, whatever leads there.
 */
export type FloorAccess = 'open' | 'explored' | 'shut';

/**
 * The one rule for which levels players may know. The GM's switch (`SceneLevel.onPlayersMap`) wins either
 * way. Unset, a level is theirs once they have been there: a token of the party stands on it, or the player
 * who looks explored it. Nothing else offers one, fog on it neither: a level fogged in part is not one the
 * GM has shown, and a cellar the party knows nothing of waits for the GM.
 */
export function floorAccess(level: SceneLevel, { levels, objects }: FloorsScene): FloorAccess {
  if (level.onPlayersMap !== undefined) return level.onPlayersMap ? 'open' : 'shut';
  const tokens = isRecord(objects) && isRecord(objects.tokens) ? Object.values(objects.tokens).filter(isRecord) : [];
  const partyHere = tokens.some((token) => token.offMap !== true && onLevel(token, level.id, levels) && fogSparesToken(token as unknown as TokenEntity));
  return partyHere ? 'open' : 'explored';
}

/** Whether a player may know a level by `access`, given whether they remember exploring any of it. */
export const mayKnowFloor = (access: FloorAccess, explored: boolean): boolean => access === 'open' || (access === 'explored' && explored);

/**
 * The level a way into a scene opens for players: the one it names, else the scene's first, as on the
 * GM's map. A way in is the GM's word that players may go there, so it opens a level left unset; one
 * switched off, or that lacks a map, it never opens: then the lowest level open to all of them. Null for a
 * scene of one level, undefined where no level of it is theirs.
 */
export function playersWayInto(scene: FloorsScene, named: string | null): string | null | undefined {
  const { levels } = scene;
  if (!hasLevels(levels)) return null;
  const first = firstLevelId(levels);
  // The first level's map may be the scene's own artwork, which its file need not name.
  const opens = (id: string | null): boolean => {
    const level = levelById(levels, id);
    return level !== null && level.onPlayersMap !== false && (level.id === first || level.background !== null);
  };
  if (named !== null && opens(named)) return named;
  if (opens(first)) return first;
  return levels.find((level) => level.background !== null && floorAccess(level, scene) === 'open')?.id;
}
