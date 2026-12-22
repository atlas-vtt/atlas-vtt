import { fogSparesToken } from '../characters/partyTokens';
import { readSceneLighting, tokenVisionOn } from '../lighting/sceneLightingOptions';
import type { TokenEntity } from '../types';
import type { SceneLevel } from '../types/sceneLevelTypes';
import { isRecord } from '../utils/guards';
import { sceneHasVision } from '../vision/tokenSightPolicy';
import { onLevel, type SceneLevels } from '../levels/sceneLevels';

/** What of a scene decides which of its levels players may switch to on their Map screen: its saved state, or the store's. */
export interface FloorsScene {
  readonly levels?: SceneLevels;
  readonly lighting?: unknown;
  readonly objects?: unknown;
}

const recordsOf = (objects: unknown, kind: string): Record<string, unknown>[] => {
  const all = isRecord(objects) && isRecord(objects[kind]) ? objects[kind] : {};
  return Object.values(all).filter(isRecord);
};

/**
 * Whether players may switch to level `level` of a scene on their Map screen: as the GM set it
 * (`SceneLevel.onPlayersMap`), else where the GM already decides what players see of it, or the party
 * is there. That is a level with fog on it (what shows is what the GM opened), one of a scene players
 * see through their tokens' eyes (what shows is what they explored) and one a token of the party
 * stands on. Any other level would show whole the moment it was offered, a cellar the party knows
 * nothing of too, so it waits for the GM. A level without a map of its own shows nothing.
 */
export function floorOnPlayersMap(level: SceneLevel, { levels, lighting, objects }: FloorsScene): boolean {
  if (level.onPlayersMap !== undefined) return level.onPlayersMap;
  const here = (entry: Record<string, unknown>): boolean => onLevel(entry, level.id, levels);
  if (recordsOf(objects, 'fog').some(here)) return true;
  const tokens = recordsOf(objects, 'tokens').filter((token) => token.offMap !== true) as unknown as (TokenEntity & Record<string, unknown>)[];
  const light = readSceneLighting(lighting);
  if (light.enabled && tokenVisionOn(light) && sceneHasVision(Object.fromEntries(tokens.map((token, index) => [String(index), token])))) return true;
  return tokens.some((token) => here(token) && fogSparesToken(token));
}
