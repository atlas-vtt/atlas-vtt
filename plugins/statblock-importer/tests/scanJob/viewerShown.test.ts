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

  it('is none until one is opened, and the pages stay where they are as one is', () => {
    const open = after({ type: 'open', id: 'goblin' });
    expect([open.shown, open.picked, open.page]).toEqual(['goblin', false, 1]);
    expect(viewerReducer(open, { type: 'select', id: 'goblin' }).picked).toBe(true);
    expect(viewerReducer(open, { type: 'back' }).shown).toBeNull();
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

  it('stays as the pages turn, until the user goes back, opens another or lets go of it with Escape', () => {
    const picked = after({ type: 'select', id: 'goblin' }, { type: 'step', step: 1, pageCount: 8 }, { type: 'goto', page: 6, pageCount: 8 });
    expect([picked.shown, picked.picked]).toEqual(['goblin', false]);
    expect(viewerReducer(picked, { type: 'select', id: 'ogre' }).shown).toBe('ogre');
    expect(viewerReducer(picked, { type: 'cancel' }).shown).toBeNull();
  });

  it('is the one art is picked for, on whatever page the picture is found', () => {
    const found = after({ type: 'open', id: 'goblin' }, { type: 'pickArt', statblockId: 'goblin' }, { type: 'step', step: 1, pageCount: 8 }, { type: 'dragEnd' });
    expect([found.shown, found.tool.kind]).toEqual(['goblin', 'browse']);
  });

  it('lets go of what was pointed at or asked of it as the user goes back, and stays closed where a step is taken back over the list', () => {
    const pointing = after({ type: 'point', statblockId: 'goblin', key: 'hp' });
    const back = viewerReducer(pointing, { type: 'back' });
    expect([back.shown, back.tool.kind, back.field]).toEqual([null, 'browse', null]);
    expect(viewerReducer(back, { type: 'wentBack', id: 'goblin' }).shown).toBeNull();
    expect(viewerReducer(after({ type: 'open', id: 'ogre' }), { type: 'wentBack', id: 'goblin' }).shown).toBe('goblin');
  });

  it('takes a tool taken up for it along as it goes, and for another as that one opens', () => {
    const picking = after({ type: 'open', id: 'goblin' }, { type: 'pickArt', statblockId: 'goblin' });
    const adding = after({ type: 'open', id: 'goblin' }, { type: 'addBox', partOf: 'goblin' });
    expect([picking, adding].map((state) => viewerReducer(state, { type: 'back' }).tool.kind)).toEqual(['browse', 'browse']);
    expect([picking, adding].map((state) => viewerReducer(state, { type: 'select', id: 'ogre' }).tool.kind)).toEqual(['browse', 'browse']);
    // Art asked for from the list, with no statblock open.
    expect(viewerReducer(after({ type: 'pickArt', statblockId: 'goblin' }), { type: 'back' }).tool.kind).toBe('browse');
    // A box for a new statblock is about none.
    expect(viewerReducer(after({ type: 'open', id: 'goblin' }, { type: 'addBox' }), { type: 'select', id: 'ogre' }).tool.kind).toBe('box');
  });
});

describe('the token open in the strip', () => {
  it('closes on the way back and by Escape, and with a change of what the strip lists', () => {
    const open = after({ type: 'mode', mode: 'tokens' }, { type: 'openToken', key: 'token:t1' });
    expect(open.token).toBe('token:t1');
    expect([viewerReducer(open, { type: 'back' }).token, viewerReducer(open, { type: 'cancel' }).token, viewerReducer(open, { type: 'mode', mode: 'statblocks' }).token]).toEqual([null, null, null]);
    const statblock = viewerReducer(open, { type: 'open', id: 'goblin' });
    expect([statblock.mode, statblock.shown, statblock.tool.kind]).toEqual(['statblocks', 'goblin', 'browse']);
    const turned = viewerReducer(open, { type: 'goto', page: 6, pageCount: 8, show: 'ogre' });
    expect([turned.mode, turned.shown, turned.token, turned.page]).toEqual(['statblocks', 'ogre', null, 6]);
  });

  it('gives the grid back to one drawn on a page', () => {
    const drawn = after({ type: 'mode', mode: 'tokens' }, { type: 'openToken', key: 'token:t1' }, { type: 'dragEnd' });
    expect([drawn.token, drawn.tool.kind]).toEqual([null, 'crop']);
  });
});
