import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

/** The layers of a `box-shadow`, its commas inside colours left alone. */
const layers = (shadow: string): string[] => shadow.replace(/^box-shadow:\s*/, '').split(/,(?![^(]*\))/).map((each) => each.trim());

describe('a cover of the stash', () => {
  it('casts a deeper shadow in the open column than on the heap, with the same frame', () => {
    const heap = declarations('.asi-importer.asi-panel-layer .asi-stash__face').find((each) => each.startsWith('box-shadow:')) ?? '';
    const open = declarations('.asi-importer.asi-panel-layer .asi-stash__card[data-open] .asi-stash__face').find((each) => each.startsWith('box-shadow:')) ?? '';
    expect([layers(heap).length, layers(open).length]).toEqual([3, 4]);
    expect(layers(open)[0]).toBe(layers(heap)[0]);
    // The wide layers fall below the cover, each wider and further down than the one before.
    const wide = layers(open).slice(1).map((layer) => (/^0 (\d+)px (\d+)px rgba\(0, 0, 0, 0\.\d+\)$/.exec(layer) ?? []).slice(1).map(Number));
    expect(wide.every(([down = 0, blur = 0], at) => down > 0 && blur > down && (at === 0 || (down > (wide[at - 1]?.[0] ?? 0) && blur > (wide[at - 1]?.[1] ?? 0)))), JSON.stringify(wide)).toBe(true);
  });
});
