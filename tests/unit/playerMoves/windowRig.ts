import { vi, type Mock } from 'vitest';
import { PlayerTokenMoves } from '../../../src/app/playerMoves/PlayerTokenMoves';
import { playerMoveScene } from '../../../src/app/playerMoves/moveScene';
import type { TokenMoves } from '../../../src/app/online/gm/moveShare';
import type { MapView } from '../../../src/app/online/gm/mapView';
import { SettingsService } from '../../../src/app/services/SettingsService';
import type { ArtFloors } from '../../../src/app/levels/levelSurfaces';
import { runUntracked } from '../../../src/app/stores/history';
import type { TvRotation } from '../../../src/app/services/tableTvSettings';
import type { TokenEntity } from '../../../src/app/types';
import type { PlayerFrame } from '../../../src/app/types/playerFrame';
import type { WallSegment } from '../../../src/app/types/wallTypes';
import type { InitiativeState } from '../../../src/app/types/initiativeTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import type { PointerInit } from '../../helpers/pointerEvents';
import { STORE_FACTORY, table as realTable, type StoreFactory, type Table } from '../online/gm/realStore';

const { createViewAtlasStore } = (await import(/* @vite-ignore */ STORE_FACTORY)) as { createViewAtlasStore: StoreFactory };

/** The window shows the map's corner at its own size, so a point of the window is that point of the map. */
const FRAME: PlayerFrame = { width: 1024, height: 768, resolution: 1, antialias: false, centerX: 512, centerY: 384, scale: 1 };

export interface Rig {
  readonly table: Table;
  readonly settings: SettingsService;
  readonly moves: PlayerTokenMoves;
  readonly layer: HTMLElement;
  /** The tokens the players' picture does not show, though they are the party's. */
  readonly unseen: Set<string>;
  frame: PlayerFrame | null;
  /** What the view draws of the levels' maps; not known unless a test says so. */
  art: ArtFloors | undefined;
  /** What hears the presses, which holds a pressed pointer's capture. */
  readonly surface: HTMLElement;
  readonly rotation: Mock<() => TvRotation>;
  point(type: string, x: number, y: number, init?: PointerInit): void;
  place(id: string): number[];
  edit(recipe: (draft: { objects: { tokens: Record<string, TokenEntity>; walls?: Record<string, WallSegment> }; initiative?: Partial<InitiativeState>; lighting: { enabled: boolean } }) => void): void;
}

let rigs: PlayerTokenMoves[] = [];

/** Ends every rig a test made. */
export function endRigs(): void {
  rigs.forEach((moves) => moves.destroy());
  rigs = [];
  document.body.empty();
}

/** Tokens move by the speed they state themselves, by no steps. */
const OWN_SPEEDS: TokenMoves = { rules: () => ({ steps: [], countPerTurn: false }), speedOf: (token) => token.speed ?? null, prepare: () => undefined };

/** The ogre (105, 105) and the bear (315, 105) are the party's, the wolf (525, 105) is the GM's. */
export function rig(allowed = true, movement: TokenMoves = OWN_SPEEDS): Rig {
  const table = realTable(createViewAtlasStore);
  const { app } = createInMemoryApp();
  const settings = new SettingsService(app);
  if (allowed) settings.set('localPlayerView', { playersMoveTokens: true });
  const unseen = new Set<string>();
  const view = {
    atlasStore: table.store,
    renderer: {
      getGridOptions: () => ({ size: 70 }),
      getMapRect: () => ({ x: 0, y: 0, width: 2000, height: 1500 }),
      getTokenRenderer: () => ({ tokenMovement: () => movement, collectionRules: () => ({ resources: () => [] }) }),
      getMeasureRenderer: () => null,
      getLightingController: () => ({ renderer: { artFloors: () => made.art } }),
      playerRollTokens: (_map: string, ids: readonly string[]) => new Map(ids.filter((id) => !unseen.has(id)).map((id) => [id, {}])),
    },
  } as unknown as MapView;
  const surface = document.body.createDiv();
  surface.createEl('canvas').id = 'atlas-player-canvas';
  const layer = surface.createDiv();
  const scene = playerMoveScene(view);
  const made: Rig = {
    table, settings, layer, surface, unseen, frame: FRAME, art: undefined, rotation: vi.fn(() => 0 as const),
    moves: new PlayerTokenMoves(settings, { scene: () => scene, frame: () => made.frame, rotation: () => made.rotation() }),
    point: (type, x, y, init = {}) => {
      layer.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerType: 'touch', ...init } as PointerEventInit));
    },
    place: (id) => {
      const token = table.store.getState().objects.tokens[id];
      return [token?.x ?? Number.NaN, token?.y ?? Number.NaN];
    },
    edit: (recipe) => runUntracked(table.store, () => table.store.setState((draft) => recipe(draft as never))),
  };
  made.edit((draft) => {
    (draft as unknown as { mapPath: string }).mapPath = 'Scenes/Cave.atlasmap';
    for (const id of ['ogre', 'bear']) draft.objects.tokens[id]!.side = 'players';
  });
  made.moves.mount(layer);
  made.moves.present();
  rigs.push(made.moves);
  return made;
}

/** A finger takes what lies at `from` and carries it to `to`, without letting go. */
export function carry(r: Rig, from: [number, number], to: [number, number], init: PointerInit = {}): void {
  r.point('pointerdown', ...from, init);
  r.point('pointermove', (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, init);
  r.point('pointermove', ...to, init);
}
export const drag = (r: Rig, from: [number, number], to: [number, number], init: PointerInit = {}): void => {
  carry(r, from, to, init);
  r.point('pointerup', ...to, init);
};
export const steps = (r: Rig): number => r.table.history.getState().pastStates.length;
export const note = (r: Rig): string | undefined => r.layer.querySelector('.atlas-player-move-note')?.textContent ?? undefined;
