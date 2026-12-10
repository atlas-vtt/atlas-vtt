import { describe, expect, it } from 'vitest';
import { lightMenuEntries } from '../../src/app/pixi/lighting/lightingMenus';
import type { ContextMenuEntry } from '../../src/app/react/components/context-menu/AtlasContextMenu';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { genericLight } from '../mocks/lights';

/** A map with three lights, the first two selected. */
function setup(): { store: ReturnType<typeof createViewAtlasStore>; ids: string[]; steps: () => number; undo: () => void } {
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `light-menu-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setSceneLighting({ enabled: true });
  const ids = [100, 200, 300].map((x) => store.getState().addObject('lights', { x, y: 100, emission: genericLight('torch') }));
  store.getState().setSelection([ids[0]!, ids[1]!]);
  const history = getHistoryStore(store)!;
  history.getState().clear();
  return { store, ids, steps: () => history.getState().pastStates.length, undo: () => history.getState().undo() };
}

function click(entries: ContextMenuEntry[], label: string): void {
  const entry = entries.find((one) => one.type === 'item' && one.label === label);
  if (!entry || entry.type !== 'item') throw new Error(`No entry ${label}`);
  entry.onClick?.();
}

describe('the menu of a light among several selected', () => {
  it('turns off every selected light as one undo step, and leaves a light outside the selection alone', () => {
    const { store, ids, steps, undo } = setup();
    click(lightMenuEntries(store, ids[1]!), 'Turn off');
    expect(ids.map((id) => store.getState().objects.lights[id]?.hidden === true)).toEqual([true, true, false]);
    expect(steps()).toBe(1);
    undo();
    expect(ids.map((id) => store.getState().objects.lights[id]?.hidden === true)).toEqual([false, false, false]);
  });

  it('deletes every selected light as one undo step', () => {
    const { store, ids, steps } = setup();
    click(lightMenuEntries(store, ids[0]!), 'Delete light');
    expect(Object.keys(store.getState().objects.lights)).toEqual([ids[2]]);
    expect(steps()).toBe(1);
  });

  it('acts on a light outside the selection alone', () => {
    const { store, ids } = setup();
    click(lightMenuEntries(store, ids[2]!), 'Delete light');
    expect(Object.keys(store.getState().objects.lights).sort()).toEqual([ids[0], ids[1]].sort());
  });
});
