import { fogSparesToken } from '../characters/partyTokens';
import { levelObjects } from '../levels/levelObjects';
import type { ArtFloors } from '../levels/levelSurfaces';
import { isLit } from '../online/gm/atlasLighting';
import type { ObservedStore, SceneState } from '../online/gm/atlasView';
import type { MapView } from '../online/gm/mapView';
import { checkAct, sceneWalls, type ActRefusal, type MoveContext } from '../online/gm/moveCheck';
import { moveLeft, playerMoveDistance } from '../online/gm/playerTurnMoves';
import type { MoveShareState } from '../online/gm/moveShare';
import type { Point } from '../online/movement/index';
import { movesOutOfTurn } from '../online/gm/turnShare';
import { tableControlsStore } from '../stores/tableControlsStore';
import { withFollowers } from '../tokens/followers';
import { mapTokens } from '../tokens/offMap';

/** The scene id moves on the player window name: the window shows one scene, and a move never outlives it. */
export const WINDOW_SCENE = 'player-window';

/** What the GM chose for the moves of players. */
export interface MoveRules {
  /** Players move only on their turn. */
  readonly movesOnTurn: boolean;
  /** In a fight a token goes no farther than its speed lets it in the turn. */
  readonly limitMoves: boolean;
}

/** What moving tokens on the player window reads and writes of the map view whose scene it shows. */
export interface PlayerMoveScene {
  readonly store: ObservedStore;
  /** The tokens players may take: the party's, where their picture shows them. */
  movable(): string[];
  /** Has the speeds read by which the GM may limit the party's tokens and those that follow them. */
  prepare(): void;
  /** The map's cell in world pixels; 0 while no map is drawn. */
  cell(): number;
  /** What the view draws of the levels' maps, by which a drop falls (`placeTokens`). */
  artFloors(): ArtFloors | undefined;
  /** What a move by `mover` is checked against, by the rules online players' moves follow. */
  context(state: Pick<SceneState, 'objects'>, mover: string, rules: MoveRules): MoveContext;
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
    prepare: () => {
      // On every level: the window may show another one next
      const tokens = mapTokens(store.getState().objects);
      const party = Object.values(tokens).filter(fogSparesToken).map(({ id }) => id);
      renderer.getTokenRenderer()?.tokenMovement().prepare(withFollowers(tokens, party), true);
    },
    cell: () => renderer.getGridOptions()?.size ?? 0,
    artFloors: () => renderer.getLightingController()?.renderer.artFloors?.(),
    context: (state, mover, { movesOnTurn, limitMoves }) => {
      const now: SceneState & Partial<MoveShareState> = store.getState();
      const map = renderer.getMapRect();
      const tokens = renderer.getTokenRenderer();
      const movement = tokens?.tokenMovement() ?? null;
      const distance = (id: string, path: readonly Point[]): number | null => {
        const token = mapTokens(state.objects)[id];
        return token === undefined ? null : playerMoveDistance(now, renderer.getMeasureRenderer()?.measurementSettingsProvider?.() ?? null, token, path);
      };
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
        turnMove: (id, path) => (limitMoves || movement?.rules().countPerTurn === true ? distance(id, path) : null),
        moveLeft: (id) => {
          const token = mapTokens(state.objects)[id];
          return token === undefined ? null : moveLeft(now, movement, limitMoves, token);
        },
        wayCost: distance,
      };
    },
  };
}

/** Why nobody at the table may move the token now, or null where they may. */
export function moveRefusal(scene: PlayerMoveScene, mover: string, tokenId: string, rules: MoveRules): ActRefusal | null {
  const verdict = checkAct(mover, { scene: WINDOW_SCENE, id: tokenId }, scene.context(scene.store.getState(), mover, rules));
  return verdict.ok ? null : verdict.reason;
}
