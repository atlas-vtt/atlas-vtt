import { describe, expect, it } from 'vitest';
import type { KeptMeasure } from '../../../../src/app/measure/measureTypes';
import { pictureBasisOf } from '../../../../src/app/online/gm/atlasMapLayers.ts';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import { EyesSight, type PictureBasis } from '../../../../src/app/online/gm/eyesSight.ts';
import { HELD_TAB, playersCanvasSource } from '../../../../src/app/online/gm/floorSource.ts';
import type { TokenEntity } from '../../../../src/app/types';
import type { LightSource } from '../../../../src/app/types/lightingTypes';
import { countsUnknownLight } from '../../../../src/app/vision/playersLights';
import { PLAYER_SIGHT_POLICY } from '../../../../src/app/vision/tokenSightPolicy';
import { fakeAtlasTab } from './fakeAtlasTab.ts';
import { GENERIC_SOURCE } from './gmLighting.ts';
import { ANA, cave, DARKNESS, LateCanvas, MAP, names, started, TORCH } from './hiddenLightTable.ts';

/**
 * What a hidden token carries lights the goblin on the GM's map; the players' page is sent none of that light, so the
 * goblin must stay as unknown as who lights it.
 */
const AURA: KeptMeasure = { id: 'aura', kind: 'measure', shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70, y: 0 }], follows: 'lurker', aura: 10, light: TORCH };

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

describe.each([true, false])('a hidden token\'s light that goes, before the GM\'s canvas has drawn it gone (Shared vision: %s)', (sharedVision) => {
  it.each<[string, (tokens: SceneState['objects']['tokens']) => SceneState['objects']['tokens']]>([
    ['the GM removes the token', ({ lurker: _gone, ...rest }) => rest],
    ['the GM puts its light out', ({ lurker, ...rest }) => ({ ...rest, lurker: { ...lurker!, light: undefined } as unknown as TokenEntity })],
  ])('tells players of nobody it shone on: %s', async (_what, without) => {
    const late = new LateCanvas();
    const state = cave({ lurker: { isHidden: true, light: TORCH } });
    const table = await started(state, { canvas: true, sharedVision, late });
    late.waiting(true);
    const dark = { ...state, objects: { ...state.objects, tokens: without(state.objects.tokens) } };
    await table.set(dark);
    await table.advance(1000);
    late.waiting(false);
    await table.set({ ...dark, objects: { ...dark.objects, tokens: { ...dark.objects.tokens } } });
    await table.advance(1000);
    expect(names(table.pages.of(ANA))).toEqual(['Ana']);
    expect(JSON.stringify(table.pages.of(ANA).inbox)).not.toMatch(/Goblin|"x":1[56]00/);
  });
});

describe('the light a floor is read by', () => {
  /** A canvas that has drawn `scene`, and whether a floor in `state` is read from it as it is. */
  const isRead = (scene: SceneState, state: SceneState): boolean => {
    const { renderer } = fakeAtlasTab({ state: () => scene, source: GENERIC_SOURCE, bounds: MAP });
    const read = { ...HELD_TAB, basis: () => pictureBasisOf(renderer) };
    const own = { light: () => ({ lit: false }) } as unknown as PictureBasis;
    const countsUnknown = (keys: readonly string[]): boolean => countsUnknownLight(keys, state.objects.tokens, Object.values(state.objects.measures ?? {}));
    const source = playersCanvasSource({ canvas: () => read, countsUnknown, tab: () => HELD_TAB }, own, new EyesSight(PLAYER_SIGHT_POLICY, { state: () => state, rules: () => undefined }));
    return source(read) === read;
  };
  const lamp = (state: SceneState): SceneState => ({ ...state, objects: { ...state.objects, lights: { lamp: { id: 'lamp', kind: 'light', x: 200, y: 200, emission: TORCH } as LightSource } } });
  const without = (state: SceneState): SceneState => { const { lurker: _gone, ...tokens } = state.objects.tokens; return { ...state, objects: { ...state.objects, tokens } }; };
  const lit = lamp(cave({ lurker: { isHidden: true, light: TORCH } }));

  it('is the canvas\'s as soon as it has drawn a hidden token\'s light gone, and wherever there is none', () => {
    const open = lamp(cave({ lurker: { light: TORCH } }));
    for (const state of [without(lit), open, lamp(cave({ lurker: { isHidden: true } })), lamp(cave({ lurker: {}, measures: { aura: AURA } }))]) expect(isRead(state, state)).toBe(true);
  });

  it('is never the canvas\'s while it shows one, however the scene has changed since', () => {
    const open = lamp(cave({ lurker: { light: TORCH } }));
    const ringed = lamp(cave({ lurker: { isHidden: true }, measures: { aura: AURA } }));
    for (const [drawn, now] of [[lit, lit], [lit, without(lit)], [lit, lamp(cave({ lurker: { isHidden: true } }))], [open, lit], [ringed, ringed], [ringed, without(ringed)], [ringed, lamp(cave({ lurker: { isHidden: true } }))]] as const) expect(isRead(drawn, now)).toBe(false);
  });
});
