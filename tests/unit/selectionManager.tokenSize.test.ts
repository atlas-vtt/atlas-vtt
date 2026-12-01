import { describe, expect, it } from 'vitest';
import { selectionHarness, tokenSprite } from '../helpers/selectionManagerHarness';

describe('a marquee and the size of tokens', () => {
  it('takes a large token by the edge of its art, far from its centre', () => {
    // Three cells on a 70 px grid draw a disc 310 px across: its box runs from 145 to 455 around (300, 300).
    const { store, drag } = selectionHarness({ tokens: { dragon: tokenSprite(300, 300, true) }, tokenSizes: { dragon: 3 } });
    drag([420, 420], [500, 500]);
    expect(store.getState().selectedIds).toEqual(['dragon']);
  });

  it('leaves a large token whose art the marquee does not reach', () => {
    const { store, drag } = selectionHarness({ tokens: { dragon: tokenSprite(300, 300, true) }, tokenSizes: { dragon: 3 } });
    drag([470, 470], [500, 500]);
    expect(store.getState().selectedIds).toEqual([]);
  });

  it('leaves a medium token the marquee passes beside', () => {
    // A medium token on a 70 px grid draws a disc 62 px across: its box ends at 331.
    const { store, drag } = selectionHarness({ tokens: { goblin: tokenSprite(300, 300, true) } });
    drag([333, 333], [400, 400]);
    expect(store.getState().selectedIds).toEqual([]);
  });
});
