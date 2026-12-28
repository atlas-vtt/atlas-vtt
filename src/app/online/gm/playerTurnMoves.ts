import { resolveMeasurementSettings, type MeasurementSettings } from '../../grid/measurementFormat';
import { fightForPlayers } from '../../initiative/playersFight';
import { inFight } from '../../initiative/turnHolders';
import { movedThisTurn } from '../../initiative/movedThisTurn';
import { levelObjects } from '../../levels/levelObjects';
import { difficultCells } from '../../mapFeatures/featureIndex';
import { mapFeatureList } from '../../mapFeatures/mapFeatures';
import { movedGameUnits } from '../../measure/dragMovement';
import type { TokenEntity } from '../../types';
import { dragPathCells } from '../marks/index.ts';
import type { Point } from '../movement/index.ts';
import type { SceneState } from './atlasView.ts';
import { rulerPath } from './dragRulers.ts';
import type { MoveShareState, TokenMoves } from './moveShare.ts';

type TurnMoveState = Pick<SceneState, 'objects' | 'grid' | 'levels' | 'viewedLevel'>;

/**
 * How far a way through `path` (snapped places) takes a token, in the map's game units, as the drag
 * ruler players and the GM see measures it: priced by the map's diagonal and difficult terrain rules
 * (`dragPathCells`). Null where it moves nothing measurable.
 */
export function playerMoveDistance(state: TurnMoveState, measurement: MeasurementSettings | null, token: Pick<TokenEntity, 'size'>, path: readonly Point[]): number | null {
  const measured = rulerPath(path);
  if (measured === null || state.grid === null) return null;
  const settings = measurement ?? resolveMeasurementSettings(undefined, state.grid);
  const difficult = difficultCells(mapFeatureList(levelObjects(state).mapFeatures));
  const cells = dragPathCells({ grid: state.grid, measurement: settings, difficult }, measured, token.size || 1, state.grid.snapToGrid ?? true);
  return movedGameUnits(cells, settings);
}

/**
 * How much farther a player may move a token in the running turn where the GM limits movement: as far
 * as the last of the map's movement steps lets its speed go (the speed itself where the map names no
 * step), less what it moved in the turn. Null where nothing limits it: the GM does not, no fight
 * runs, the token does not fight in it, or its speed is not known.
 */
export function moveLeft(state: MoveShareState, moves: TokenMoves | null, limited: boolean, token: TokenEntity): number | null {
  const fight = fightForPlayers(state);
  if (!limited || moves === null || !fight?.isActive || !inFight(fight, token.id)) return null;
  const speed = moves.speedOf(token);
  if (speed === null || !(speed > 0)) return null;
  const reach = speed * (moves.rules().steps.at(-1)?.multiple ?? 1);
  return Math.max(0, reach - movedThisTurn({ ...state, initiative: state.initiative }, token.id));
}
