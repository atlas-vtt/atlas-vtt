import { describe, expect, it } from 'vitest';
import type { KeptMeasure } from '../../../../src/app/measure/measureTypes';
import { ANA, cave, DARKNESS, names, started, TORCH } from './hiddenLightTable.ts';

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
