import { describe, expect, it } from 'vitest';
import { isShowing, placeAfter, type LayerPlace } from '../../src/panels/panelPlace';
import type { PanelMode } from '../../src/panels/panelPlace';

const at = (mode: PanelMode, place: LayerPlace) => ({ mode, place });

describe('where a panel goes', () => {
  it('switches between floating and full, and remembers the mode it switched to', () => {
    expect(placeAfter(at('floating', 'floating'), 'toggleMode')).toEqual(at('full', 'full'));
    expect(placeAfter(at('full', 'full'), 'toggleMode')).toEqual(at('floating', 'floating'));
  });

  it('goes into the stash from either mode and comes back in the mode it had', () => {
    for (const mode of ['floating', 'full'] as const) {
      const stashed = placeAfter(at(mode, mode), 'stash');
      expect(stashed).toEqual(at(mode, 'stashed'));
      expect(placeAfter(stashed!, 'show')).toEqual(at(mode, mode));
    }
  });

  it('changes nothing where the event does not apply', () => {
    expect(placeAfter(at('floating', 'stashed'), 'stash')).toBeNull();
    expect(placeAfter(at('floating', 'stashed'), 'toggleMode')).toBeNull();
    expect(placeAfter(at('full', 'full'), 'show')).toBeNull();
  });

  it('switches into the mode asked for, and a stashed panel keeps it to come back in', () => {
    expect(placeAfter(at('floating', 'floating'), 'full')).toEqual(at('full', 'full'));
    expect(placeAfter(at('full', 'full'), 'floating')).toEqual(at('floating', 'floating'));
    const stashed = placeAfter(at('floating', 'stashed'), 'full');
    expect(stashed).toEqual(at('full', 'stashed'));
    expect(placeAfter(stashed!, 'show')).toEqual(at('full', 'full'));
  });

  it('changes nothing for the mode it is already in, nor once closing', () => {
    expect(placeAfter(at('full', 'full'), 'full')).toBeNull();
    expect(placeAfter(at('floating', 'stashed'), 'floating')).toBeNull();
    expect(placeAfter(at('floating', 'closing'), 'full')).toBeNull();
  });

  it('closes from any place, and a closing panel changes no more', () => {
    for (const place of ['floating', 'full', 'stashed'] as const) expect(placeAfter(at('floating', place), 'close')?.place).toBe('closing');
    for (const event of ['stash', 'show', 'toggleMode', 'close', 'floating', 'full'] as const) expect(placeAfter(at('full', 'closing'), event)).toBeNull();
  });

  it('shows only while floating or full', () => {
    expect(['floating', 'full', 'stashed', 'closing'].map((place) => isShowing({ place: place as LayerPlace }))).toEqual([true, true, false, false]);
  });
});
