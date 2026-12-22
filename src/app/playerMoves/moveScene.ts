import { fogSparesToken } from '../characters/partyTokens';
import { levelObjects } from '../levels/levelObjects';
import { isLit } from '../online/gm/atlasLighting';
import type { ObservedStore, SceneState } from '../online/gm/atlasView';
import type { MapView } from '../online/gm/mapView';
import { checkAct, sceneWalls, type ActRefusal, type MoveContext } from '../online/gm/moveCheck';
import { playerMoveDistance } from '../online/gm/playerTurnMoves';
import { movesOutOfTurn } from '../online/gm/turnShare';
import { tableControlsStore } from '../stores/tableControlsStore';
import { mapTokens } from '../tokens/offMap';

/** The scene id moves on the player window name: the window shows one scene, and a move never outlives it. */
export const WINDOW_SCENE = 'player-window';

/** What moving tokens on the player window reads and writes of the map view whose scene it shows. */
export interface PlayerMoveScene {
  readonly store: ObservedStore;
  /** The tokens players may take: the party's, where their picture shows them. */
  movable(): string[];
  /** The map's cell in world pixels; 0 while no map is drawn. */
  cell(): number;
  /** What a move by `mover` is checked against, by the rules online players' moves follow. */
  context(state: Pick<SceneState, 'objects'>, mover: string, movesOnTurn: boolean): MoveContext;
}

/** The scene `view` shows, for the player window; null while the view has no canvas. */
export function playerMoveScene(view: MapView): PlayerMoveScene | null {
  const { atlasStore: store, renderer } = view;
  if (!renderer) return null;
  const shown = (tokenIds: string[]): string[] => {
    const { mapPath } = store.getState();
    return mapPath === null || tokenIds.length === 0 ? [] : [...renderer.playerRollTokens(mapPath, tokenIds).keys()];
  };
  const party = (): string[] => Object.values(mapTokens(levelObjects(store.getState()))).filter(fogSparesToken).map(({ id }) => id);
  const movable = (): string[] => shown(party());
  return {
    store,
    movable,
    cell: () => renderer.getGridOptions()?.size ?? 0,
    context: (state, mover, movesOnTurn) => {
      const now = store.getState();
      const map = renderer.getMapRect();
      const tokens = renderer.getTokenRenderer();
      return {
        scene: WINDOW_SCENE,
        listedToken: (id) => {
          const token = mapTokens(levelObjects(now))[id];
          return token && fogSparesToken(token) && shown([id]).length > 0 ? id : undefined;
        },
        // Whoever stands at the table moves the party's tokens
        ownerOf: () => mover,
        tokens: mapTokens(state.objects),
        map,
        walls: sceneWalls(levelObjects(now).walls, isLit(now), map),
        paused: () => tableControlsStore.getState().paused,
        outOfTurn: (id) => movesOutOfTurn(now, { movesOnTurn, definitions: tokens?.collectionRules().resources() ?? [] }, id),
        turnMove: (id, from, to) => (tokens?.tokenMovement().rules().countPerTurn === true
          ? playerMoveDistance(now, renderer.getMeasureRenderer()?.measurementSettingsProvider?.() ?? null, id, from, to)
          : null),
      };
    },
  };
}

/** Why nobody at the table may move the token now, or null where they may. */
export function moveRefusal(scene: PlayerMoveScene, mover: string, tokenId: string, movesOnTurn: boolean): ActRefusal | null {
  const verdict = checkAct(mover, { scene: WINDOW_SCENE, id: tokenId }, scene.context(scene.store.getState(), mover, movesOnTurn));
  return verdict.ok ? null : verdict.reason;
}
