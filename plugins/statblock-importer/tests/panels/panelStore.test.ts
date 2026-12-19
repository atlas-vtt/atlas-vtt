import { describe, expect, it } from 'vitest';
import { NO_PANELS, panelsReducer, type PanelAction, type PanelsState } from '../../src/panels/panelStore';

const rect = { x: 10, y: 10, width: 600, height: 400 };
const add = (id: number): PanelAction => ({ type: 'add', panel: { id, key: `book-${id}`, label: 'Book', cover: null, mode: 'floating', place: 'floating', rect } });
const run = (...actions: PanelAction[]): PanelsState => actions.reduce(panelsReducer, NO_PANELS);
const panel = (state: PanelsState, id: number) => state.panels.find((each) => each.id === id)!;

describe('a leaf\'s panels', () => {
  it('stack each new panel in front', () => {
    const state = run(add(1), add(2));
    expect(panel(state, 2).z).toBeGreaterThan(panel(state, 1).z);
  });

  it('bring a panel to the front, and leave the front one as it is', () => {
    const state = run(add(1), add(2), { type: 'front', id: 1 });
    expect(panel(state, 1).z).toBeGreaterThan(panel(state, 2).z);
    expect(panelsReducer(state, { type: 'front', id: 1 })).toBe(state);
  });

  it('make the panel stashed last the stash\'s face, and bring a shown one to the front', () => {
    const stashed = run(add(1), add(2), { type: 'place', id: 1, event: 'stash' }, { type: 'place', id: 2, event: 'stash' });
    expect(panel(stashed, 2).stashedAt).toBeGreaterThan(panel(stashed, 1).stashedAt);
    const shown = panelsReducer(stashed, { type: 'place', id: 1, event: 'show' });
    expect(panel(shown, 1)).toMatchObject({ place: 'floating', mode: 'floating' });
    expect(panel(shown, 1).z).toBeGreaterThan(panel(shown, 2).z);
  });

  it('change nothing for an event that does not apply', () => {
    const state = run(add(1));
    expect(panelsReducer(state, { type: 'place', id: 1, event: 'show' })).toBe(state);
    expect(panelsReducer(state, { type: 'place', id: 9, event: 'stash' })).toBe(state);
  });

  it('fit every box into a leaf that shrank', () => {
    const state = run(add(1), { type: 'rect', id: 1, rect: { x: 900, y: 500, width: 600, height: 400 } }, { type: 'fit', frame: { width: 1000, height: 700 } });
    expect(panel(state, 1).rect).toEqual({ x: 400, y: 300, width: 600, height: 400 });
  });

  it('keep a shaped box in its shape as the leaf shrinks, and give the plain box back as the shape goes', () => {
    const frame = { width: 1600, height: 1000 };
    const shaped = run(add(1), { type: 'shape', id: 1, shape: { ratio: 0.75, gap: 0 }, frame, opened: null });
    expect(panel(shaped, 1).rect).toEqual({ x: 70, y: 0, width: 480, height: 640 });
    const fitted = panelsReducer(shaped, { type: 'fit', frame: { width: 1000, height: 300 } });
    expect(panel(fitted, 1).rect).toEqual({ x: 197.5, y: 0, width: 225, height: 300 });
    expect(panel(panelsReducer(shaped, { type: 'shape', id: 1, shape: null, frame, opened: null }), 1).rect).toEqual(rect);
  });

  it('take a new label and cover, and forget a panel that has gone', () => {
    const state = run(add(1), { type: 'meta', id: 1, label: 'Bestiary', cover: 'app://cover.png' }, add(2), { type: 'remove', id: 2 });
    expect(state.panels.map((each) => [each.id, each.label, each.cover])).toEqual([[1, 'Bestiary', 'app://cover.png']]);
  });
});
