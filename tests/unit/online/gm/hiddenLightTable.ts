import type { WorkspaceLeaf } from 'obsidian';
import type { KeptMeasure } from '../../../../src/app/measure/measureTypes';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { GmTab } from '../../../../src/app/online/gm/floorSource.ts';
import { gmTabOf } from '../../../../src/app/online/gm/gmTab.ts';
import type { MapCanvas } from '../../../../src/app/online/gm/mapView.ts';
import type { FloorLight } from '../../../../src/app/perception/playersPerception';
import type { GmMarkSource } from '../../../../src/app/online/gm/MarkShare.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import type { Measurements } from '../../../../src/app/pixi/measure/measurements';
import type { TokenEntity } from '../../../../src/app/types';
import type { LightEmission } from '../../../../src/app/types/lightingTypes';
import type { WallSegment } from '../../../../src/app/types/wallTypes';
import { fakeAtlasTab } from './fakeAtlasTab.ts';
import { GENERIC_SOURCE, PLAYER_SETTINGS } from './gmLighting.ts';
import { FakeLaser } from './markHarness.ts';
import type { PlayerPage } from './playerPages.ts';
import { GRID_SIZE, sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';

/** Ana plays the token `ana`, Ben the token `ben`, where a cave has one. */
export const ANA = 'a'.repeat(20);
export const BEN = 'b'.repeat(20);
export const MAP = { width: 3000, height: 3000 };
const IMAGES = new Map([['maps/cave.webp', new Uint8Array([9, 9, 9])]]);
export const TORCH: LightEmission = { bright: 10, dim: 20, color: '#ff7a2a', intensity: 1, animation: 'torch' };
export const DARKNESS: LightEmission = { bright: 0, dim: 20, color: '#000000', intensity: 1, animation: 'none', darkness: true };

export interface Cave {
  readonly lurker: Partial<TokenEntity>;
  readonly measures?: Record<string, KeptMeasure>;
  readonly ambient?: number;
  /** Where Ben's character stands; unset, he has none here. */
  readonly ben?: Pick<TokenEntity, 'x' | 'y'>;
  readonly walls?: Record<string, WallSegment>;
}

const who = (id: string, name: string, x: number, changes: Partial<TokenEntity> = {}): TokenEntity => ({ ...token(id, { x, y: 1000 }), kind: 'character', name, ...changes } as TokenEntity);
const SEES = { vision: { enabled: true, senses: [] } };

/** A dark cave: Ana sees where there is light, a goblin stands far off in the dark, and by it the lurker. */
export function cave({ lurker, measures = {}, ambient = 0, ben, walls = {} }: Cave): SceneState {
  const tokens = [who('ana', 'Ana', 500, SEES), who('goblin', 'Goblin', 1500), who('lurker', 'Lurker', 1600, lurker), ...(ben === undefined ? [] : [who('ben', 'Ben', ben.x, { ...SEES, ...ben })])];
  const state = sceneState({ lighting: { enabled: true, ambient } });
  return { ...state, objects: { ...state.objects, tokens: Object.fromEntries(tokens.map((one) => [one.id, one])), measures, walls } };
}

/** The GM's marks where the measure tool shows `records`; it stands on tokens where they stand. */
export function marksOf(records: Measurements, state: () => SceneState): GmMarkSource {
  return {
    measurements: { get: () => records, subscribe: () => () => undefined }, laser: new FakeLaser(), laserLook: () => ({ color: '#ff0059', size: 16 }),
    footprints: () => Object.values(state().objects.tokens).map(({ id, x, y }) => ({ id, x, y, radius: GRID_SIZE / 2 })),
  };
}

/** The GM's canvas as it stands between a change of the scene and its next drawing: its light is the one it drew last. */
export class LateCanvas {
  private last: FloorLight | null = null;
  private waits = false;

  /** Whether the canvas has yet to draw what changed. */
  waiting(waits: boolean): void {
    this.waits = waits;
  }

  over(renderer: MapCanvas): MapCanvas {
    const now = renderer.sightSource();
    const sight = { ...now, light: () => (this.last === null || !this.waits ? (this.last = now.light()) : this.last) };
    return { ...renderer, sightSource: () => sight, playerRollTokens: (mapPath, tokenIds) => renderer.playersPerception().shown(sight, mapPath, tokenIds) };
  }
}

export interface TableOptions {
  /** Whether the GM looks at the cave; else its canvas has not drawn it, so that it is worked out on the CPU. */
  readonly canvas: boolean;
  readonly sharedVision: boolean;
  readonly late?: LateCanvas;
  /** What the GM measures; nothing by default. */
  readonly measurements?: Measurements;
  readonly groupOf?: (player: string) => number | undefined;
  /** Hears each time the GM's canvas is shown the players' cursors. */
  readonly cursorsShown?: () => void;
}

/** The GM's tab over a table's scene, its canvas drawing it late. */
export function lateTab(table: ShareHarness, bounds: { readonly width: number; readonly height: number }, late: LateCanvas): GmTab {
  const fake = fakeAtlasTab({ state: () => table.state(), source: GENERIC_SOURCE, bounds, grid: () => ({ size: GRID_SIZE }) });
  const store = { getState: () => table.state(), setState: () => undefined, subscribe: () => () => undefined };
  const marks = { source: () => null, showPlayers: () => undefined, showPlayerDrags: () => undefined, showPlayerCursors: () => undefined, showPlayerStrokes: () => undefined };
  const tab = gmTabOf({ leaf: { view: fake.view } as unknown as WorkspaceLeaf, view: fake.view, store, renderer: late.over(fake.renderer) }, marks);
  return { ...tab, sourceOf: (floor, cpu) => (table.state().viewedLevel === floor ? tab : cpu) };
}

/** A running table in `state`, everyone with a character seated. */
export async function started(state: SceneState, { canvas, sharedVision, late, measurements, groupOf, cursorsShown }: TableOptions): Promise<ShareHarness> {
  const owners: Record<string, string> = { ana: ANA, ben: BEN };
  const online = Object.keys(state.objects.tokens).flatMap((id) => owners[id] ?? []);
  const seats: SeatSource = { onlinePlayers: () => online, ownerOf: (id) => owners[id], claimOf: () => null, ...(groupOf !== undefined && { sightGroupOf: groupOf }) };
  const table = shareHarness(state, IMAGES, seats);
  table.pages.join(...online);
  table.settings = { ...PLAYER_SETTINGS, sharedVision };
  const drawn = fakeAtlasTab({ state: () => table.state(), source: GENERIC_SOURCE, bounds: MAP, grid: () => ({ size: GRID_SIZE }) });
  const fake = late === undefined ? drawn : { ...drawn, renderer: late.over(drawn.renderer) };
  const store = { getState: () => table.state(), setState: () => undefined, subscribe: () => () => undefined };
  const marks = measurements === undefined ? null : marksOf(measurements, () => table.state());
  const tab = gmTabOf({ leaf: { view: fake.view } as unknown as WorkspaceLeaf, view: fake.view, store, renderer: fake.renderer }, {
    source: () => marks, showPlayers: () => undefined, showPlayerDrags: () => undefined, showPlayerCursors: () => cursorsShown?.(), showPlayerStrokes: () => undefined,
  });
  table.gmTab = canvas ? tab : { ...tab, sourceOf: (_floor, cpu) => cpu };
  table.share.start();
  await table.set(state);
  await table.advance(1000);
  return table;
}

/** The names of the tokens a page shows. */
export const names = (page: PlayerPage): string[] => page.tokens.map(({ name }) => name ?? '?').sort();
