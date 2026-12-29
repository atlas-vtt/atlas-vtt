import { describe, expect, it } from 'vitest';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';

function after(...actions: ViewerAction[]): ViewerState {
  return actions.reduce(viewerReducer, initialViewer(1));
}

describe('the statblock the strip shows', () => {
  it('is the one picked, and never changes as the pointer passes over another', () => {
    expect(initialViewer().shown).toBeNull();
    const picked = after({ type: 'select', id: 'goblin' }, { type: 'hover', id: 'ogre' });
    expect([picked.hovered, picked.shown, picked.picked]).toEqual(['ogre', 'goblin', true]);
    expect(viewerReducer(picked, { type: 'select', id: 'ogre' }).shown).toBe('ogre');
  });

  it('is the first in view where none is picked, and then stays though another is found before it', () => {
    const settled = after({ type: 'settle', id: 'goblin' });
    expect([settled.shown, settled.picked]).toEqual(['goblin', false]);
    expect(viewerReducer(settled, { type: 'select', id: 'goblin' }).picked).toBe(true);
  });

  it('is the one turned to by name, on another spread or the same', () => {
    const picked = after({ type: 'select', id: 'goblin' });
    const chosen = viewerReducer(picked, { type: 'goto', page: 6, pageCount: 8, show: 'ogre' });
    expect([chosen.page, chosen.hovered, chosen.shown]).toEqual([6, null, 'ogre']);
    expect(viewerReducer(picked, { type: 'goto', page: 2, pageCount: 8, show: 'ogre' }).shown).toBe('ogre');
    expect(viewerReducer(chosen, { type: 'goto', page: 6, pageCount: 8, show: 'ogre' })).toBe(chosen);
    // Turned to again once the first turn is drawn: its place is brought into the view again.
    expect(viewerReducer(viewerReducer(chosen, { type: 'turned' }), { type: 'goto', page: 6, pageCount: 8, show: 'ogre' }).turn).toBe(6);
  });

  it('goes back to the first in view when the pages turn, and stays on a page of the same spread', () => {
    const picked = after({ type: 'select', id: 'goblin' });
    expect(viewerReducer(picked, { type: 'goto', page: 2, pageCount: 8 }).shown).toBe('goblin');
    expect(viewerReducer(picked, { type: 'step', step: 1, pageCount: 8 }).shown).toBeNull();
    expect(viewerReducer(picked, { type: 'goto', page: 6, pageCount: 8 }).shown).toBeNull();
  });
});
