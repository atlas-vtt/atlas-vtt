import { describe, expect, it } from 'vitest';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';

function after(...actions: ViewerAction[]): ViewerState {
  return actions.reduce(viewerReducer, initialViewer(1));
}

describe('the statblock the strip shows', () => {
  it('is the one whose box the pointer entered last, and stays when the pointer leaves it', () => {
    expect(initialViewer().shown).toBeNull();
    const hovered = after({ type: 'hover', id: 'goblin' });
    expect([hovered.hovered, hovered.shown]).toEqual(['goblin', 'goblin']);
    const left = viewerReducer(hovered, { type: 'hover', id: null });
    expect([left.hovered, left.shown]).toEqual([null, 'goblin']);
    expect(viewerReducer(left, { type: 'hover', id: 'ogre' }).shown).toBe('ogre');
  });

  it('is the one turned to by name, without a hover, on another spread or the same', () => {
    const hovered = after({ type: 'hover', id: 'goblin' }, { type: 'hover', id: null });
    const chosen = viewerReducer(hovered, { type: 'goto', page: 6, pageCount: 8, show: 'ogre' });
    expect([chosen.page, chosen.hovered, chosen.shown]).toEqual([6, null, 'ogre']);
    expect(viewerReducer(hovered, { type: 'goto', page: 2, pageCount: 8, show: 'ogre' }).shown).toBe('ogre');
    expect(viewerReducer(chosen, { type: 'goto', page: 6, pageCount: 8, show: 'ogre' })).toBe(chosen);
    // Turned to again once the first turn is drawn: the card there is brought into the view again.
    expect(viewerReducer(viewerReducer(chosen, { type: 'turned' }), { type: 'goto', page: 6, pageCount: 8, show: 'ogre' }).turn).toBe(6);
  });

  it('goes back to the first in view when the pages turn, and stays on a page of the same spread', () => {
    const hovered = after({ type: 'hover', id: 'goblin' }, { type: 'hover', id: null });
    expect(viewerReducer(hovered, { type: 'goto', page: 2, pageCount: 8 }).shown).toBe('goblin');
    expect(viewerReducer(hovered, { type: 'step', step: 1, pageCount: 8 }).shown).toBeNull();
    expect(viewerReducer(hovered, { type: 'goto', page: 6, pageCount: 8 }).shown).toBeNull();
  });
});
