import type { WorkspaceLeaf } from 'obsidian';
import { describe, expect, it } from 'vitest';
import type { KeptMeasure } from '../../../../src/app/measure/measureTypes';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import { gmTabOf } from '../../../../src/app/online/gm/gmTab.ts';
import type { GmMarkSource } from '../../../../src/app/online/gm/MarkShare.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import type { TokenEntity } from '../../../../src/app/types';
import type { LightEmission } from '../../../../src/app/types/lightingTypes';
import { fakeAtlasTab } from './fakeAtlasTab.ts';
import { GENERIC_SOURCE, PLAYER_SETTINGS } from './gmLighting.ts';
import { FakeLaser } from './markHarness.ts';
import type { PlayerPage } from './playerPages.ts';
import { GRID_SIZE, sceneState, shareHarness, token, type ShareHarness } from './shareHarness.ts';

/**
 * A dark cave: Ana sees where there is light, a goblin stands far off in the dark, and by it a token the GM hides. What
 * that one carries lights the goblin on the GM's map; the players' page is sent none of that light, so the goblin
 * must stay as unknown as who lights it.
 */
const ANA = 'a'.repeat(20);
const MAP = { width: 3000, height: 3000 };
const IMAGES = new Map([['maps/cave.webp', new Uint8Array([9, 9, 9])]]);
const TORCH: LightEmission = { bright: 10, dim: 20, color: '#ff7a2a', intensity: 1, animation: 'torch' };
const DARKNESS: LightEmission = { bright: 0, dim: 20, color: '#000000', intensity: 1, animation: 'none', darkness: true };
const AURA: KeptMeasure = { id: 'aura', kind: 'measure', shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], follows: 'lurker', aura: 10, light: TORCH };

const who = (id: string, name: string, x: number, changes: Partial<TokenEntity> = {}): TokenEntity => ({ ...token(id, { x, y: 1000 }), kind: 'character', name, ...changes } as TokenEntity);

function cave({ lurker, measures = {}, ambient = 0 }: { lurker: Partial<TokenEntity>; measures?: Record<string, KeptMeasure>; ambient?: number }): SceneState {
  const tokens = [who('ana', 'Ana', 500, { vision: { enabled: true, senses: [] } }), who('goblin', 'Goblin', 1500), who('lurker', 'Lurker', 1600, lurker)];
  const state = sceneState({ lighting: { enabled: true, ambient } });
  return { ...state, objects: { ...state.objects, tokens: Object.fromEntries(tokens.map((one) => [one.id, one])), measures } };
}

const NO_MARKS = { source: () => null, showPlayers: () => undefined, showPlayerDrags: () => undefined, showPlayerCursors: () => undefined, showPlayerStrokes: () => undefined };

/** A table whose GM looks at the cave (`canvas`) or whose canvas has not drawn it, so that it is worked out on the CPU. */
async function started(state: SceneState, { canvas, sharedVision, marks = null }: { canvas: boolean; sharedVision: boolean; marks?: GmMarkSource | null }): Promise<ShareHarness> {
  const seats: SeatSource = { onlinePlayers: () => [ANA], ownerOf: (id) => (id === 'ana' ? ANA : undefined), claimOf: () => null };
  const table = shareHarness(state, IMAGES, seats);
  table.pages.join(ANA);
  table.settings = { ...PLAYER_SETTINGS, sharedVision };
  const fake = fakeAtlasTab({ state: () => table.state(), source: GENERIC_SOURCE, bounds: MAP, grid: () => ({ size: GRID_SIZE }) });
  const store = { getState: () => table.state(), setState: () => undefined, subscribe: () => () => undefined };
  const tab = gmTabOf({ leaf: { view: fake.view } as unknown as WorkspaceLeaf, view: fake.view, store, renderer: fake.renderer }, { ...NO_MARKS, source: () => marks });
  table.gmTab = canvas ? tab : { ...tab, sourceOf: (_floor, cpu) => cpu };
  table.share.start();
  await table.set(state);
  await table.advance(1000);
  return table;
}

const names = (page: PlayerPage): string[] => page.tokens.map(({ name }) => name ?? '?').sort();

describe.each([[true, true], [true, false], [false, true], [false, false]])('what a hidden token carries (the GM looks: %s, Shared vision: %s)', (canvas, sharedVision) => {
  const at = { canvas, sharedVision };

  it('shows players nobody who stands in its light', async () => {
    for (const state of [cave({ lurker: { isHidden: true, light: TORCH } }), cave({ lurker: { isHidden: true }, measures: { aura: AURA } })]) {
      const table = await started(state, at);
      const page = table.pages.of(ANA);
      expect(names(page)).toEqual(['Ana']);
      expect(page.sight?.lights).toEqual([]);
      expect(JSON.stringify(page.inbox)).not.toMatch(/Goblin|"x":1[56]00/);
      // The GM shows it: its light is the players' too, and so is who stands in it
      const { tokens } = state.objects;
      await table.set({ ...state, objects: { ...state.objects, tokens: { ...tokens, lurker: { ...tokens.lurker!, isHidden: false } } } });
      await table.advance(1000);
      expect(names(page)).toEqual(['Ana', 'Goblin', 'Lurker']);
      // And hidden again, both are gone
      await table.set(state);
      await table.advance(1000);
      expect(names(page)).toEqual(['Ana']);
    }
  });

  it('takes nobody away by its darkness, which players\' pages know nothing of', async () => {
    const table = await started(cave({ lurker: { isHidden: true, light: DARKNESS }, ambient: 1 }), at);
    expect(names(table.pages.of(ANA))).toEqual(['Ana', 'Goblin']);
  });
});

describe('a measurement from who stands in a hidden token\'s light', () => {
  it('is told to no player, as the GM\'s canvas sees more than they do', async () => {
    const reach = { id: 'reach', kind: 'measure', shape: 'circle', points: [{ x: 1500, y: 1000 }, { x: 1700, y: 1000 }], follows: 'goblin', aura: 10 } as KeptMeasure;
    const records = { live: null, kept: [reach] };
    const marks = {
      measurements: { get: () => records, subscribe: () => () => undefined }, laser: new FakeLaser(), laserLook: () => ({ color: '#ff0059', size: 16 }), footprints: () => [], fog: () => null,
      seen: () => (id: string) => id !== 'lurker', onPlayersViewChange: () => () => undefined,
    } as unknown as GmMarkSource;
    const hidden = await started(cave({ lurker: { isHidden: true, light: TORCH }, measures: { reach } }), { canvas: true, sharedVision: true, marks });
    const shown = await started(cave({ lurker: { light: TORCH }, measures: { reach } }), { canvas: true, sharedVision: true, marks });
    expect(JSON.stringify(shown.pages.of(ANA).all('marks'))).toContain('"aura"');
    expect(JSON.stringify(hidden.pages.of(ANA).all('marks'))).not.toContain('"aura"');
  });
});
