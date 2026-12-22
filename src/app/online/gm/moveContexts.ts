import { levelObjects } from '../../levels/levelObjects';
import { mapTokens } from '../../tokens/offMap';
import type { TokenEntity } from '../../types';
import type { SceneState } from './atlasView.ts';
import type { FloorSharePorts } from './floorPorts.ts';
import type { FloorStore } from './floorStore.ts';
import { sceneWalls, type MapSize, type MoveContext } from './moveCheck.ts';
import type { MoveShareState } from './moveShare.ts';
import { moveLeft, playerMoveDistance } from './playerTurnMoves.ts';
import type { SeatSource } from './seatSource.ts';
import type { TokenShare } from './TokenShare.ts';
import { movesOutOfTurn } from './turnShare.ts';

export interface MoveContextParts {
  readonly store: FloorStore;
  readonly ports: Pick<FloorSharePorts, 'atlas' | 'tokenRules' | 'tokenMoves' | 'measurement'>;
  /** The tokens of the picture player `from` sees; undefined where they are not placed on this floor. */
  readonly tokensOf: (from: string) => Pick<TokenShare, 'listedScene' | 'listedToken'> | undefined;
  readonly ownerOf: (tokenId: string) => ReturnType<SeatSource['ownerOf']>;
  readonly map: () => MapSize | null;
  /** Whether players see the scene lit. */
  readonly lit: () => boolean;
}

/**
 * What a floor's players' moves are checked against. A player acts on tokens their own picture
 * lists, and on none where they are not placed on this floor: a refusal tells where a token stands
 * only to someone who sees it.
 */
export function moveContexts({ store, ports, tokensOf, ownerOf, map, lit }: MoveContextParts): (from: string) => Omit<MoveContext, 'tokens'> {
  const token = (id: string): TokenEntity | undefined => mapTokens(levelObjects(store.getState()))[id];
  const distance = (id: string, path: Parameters<typeof playerMoveDistance>[3]): number | null => {
    const moved = token(id);
    return moved === undefined ? null : playerMoveDistance(store.getState(), ports.measurement?.() ?? null, moved, path);
  };
  const limited = (): boolean => ports.atlas().settings.limitMoves === true;
  return (from) => ({
    scene: tokensOf(from)?.listedScene ?? null,
    listedToken: (alias) => tokensOf(from)?.listedToken(alias),
    ownerOf,
    map: map(),
    // The walls of this floor, on which every token of its list stands
    walls: sceneWalls(levelObjects(store.getState()).walls, lit(), map()),
    paused: () => ports.atlas().paused,
    outOfTurn: (id) => movesOutOfTurn(store.getState(), { movesOnTurn: ports.atlas().settings.movesOnTurn === true, definitions: ports.tokenRules?.()?.resources ?? [] }, id),
    // A player's drop counts towards the turn's movement as the GM's own drag does (`DragRuler.countDrop`), and always while a limit reads the count
    turnMove: (id, path) => (limited() || ports.tokenMoves?.()?.rules().countPerTurn === true ? distance(id, path) : null),
    moveLeft: (id) => {
      const moved = token(id);
      // The store holds the fight too: the scene's type names only what every share reads
      const fight: SceneState & Partial<MoveShareState> = store.getState();
      return moved === undefined ? null : moveLeft(fight, ports.tokenMoves?.() ?? null, limited(), moved);
    },
    wayCost: distance,
  });
}
