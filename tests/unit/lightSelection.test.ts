import { describe, expect, it, vi } from 'vitest';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { WallInteraction } from '../../src/app/pixi/vision/WallInteraction';
import type { WallRenderer } from '../../src/app/pixi/vision/WallRenderer';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { genericLight } from '../mocks/lights';
import { token } from '../mocks/tokenSyncHarness';

/** A map with two torches, a wall and a goblin, and the lighting tool's selection over it. */
function setup(): { store: ViewAtlasStore; walls: WallInteraction; shown: ReturnType<typeof vi.fn>; torch: string; lamp: string; wall: string; goblin: string } {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `light-selection-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  const emission = { ...genericLight('torch'), kind: 'torch' as const };
  const torch = store.getState().addObject('lights', { x: 100, y: 100, emission });
  const lamp = store.getState().addObject('lights', { x: 300, y: 100, emission });
  const wall = store.getState().addObject('walls', { p1: { x: 0, y: 0 }, p2: { x: 0, y: 200 }, type: 'wall' });
  const goblin = 'hero';
  store.setState({ objects: { ...store.getState().objects, tokens: { [goblin]: token(200, 200) } } });
  const renderer = { setSelectedWalls: vi.fn(), forceRedraw: vi.fn() } as unknown as WallRenderer;
  const shown = vi.fn();
  const walls = new WallInteraction(store, renderer, shown);
  return { store, walls, shown, torch, lamp, wall, goblin };
}

describe('the selection of placed lights', () => {
  it('is the store\'s selection: a press selects a light alone, and adding keeps the selected tokens', () => {
    const { store, walls, torch, lamp, goblin } = setup();
    store.getState().setSelection([goblin]);
    walls.selectLight(torch, true);
    walls.selectLight(lamp, true);
    expect(store.getState().selectedIds).toEqual([goblin, torch, lamp]);
    walls.selectLight(torch, true);
    expect(store.getState().selectedIds).toEqual([goblin, lamp]);
    walls.selectLight(torch, false);
    expect(store.getState().selectedIds).toEqual([torch]);
  });

  it('keeps the selection on a plain press on a light that is already selected, so its popover edits them all', () => {
    const { store, walls, torch, lamp, goblin } = setup();
    store.getState().setSelection([goblin, torch, lamp]);
    walls.selectLight(lamp, false);
    expect(store.getState().selectedIds).toEqual([goblin, torch, lamp]);
  });

  it('shows on the markers whatever selects the lights, and only when it changed', () => {
    const { store, walls, shown, torch, lamp, goblin } = setup();
    store.getState().setSelection([torch, goblin]);
    expect(shown).toHaveBeenLastCalledWith([torch]);
    const calls = shown.mock.calls.length;
    store.getState().setSelection([goblin, torch]);
    expect(shown.mock.calls.length).toBe(calls);
    walls.selectLight(lamp, true);
    expect(shown).toHaveBeenLastCalledWith([torch, lamp]);
  });

  it('lets go of the lights, not the tokens, when a wall is selected alone or the selection cleared', () => {
    const { store, walls, torch, wall, goblin } = setup();
    store.getState().setSelection([goblin, torch]);
    walls.selectSegment(wall);
    expect(store.getState().selectedIds).toEqual([goblin]);
    walls.selectLight(torch, true);
    walls.clearSelection();
    expect(store.getState().selectedIds).toEqual([goblin]);
    expect(walls.hasSelection()).toBe(false);
  });

  it('deletes the selected walls and lights in one go, and they leave the selection', () => {
    const { store, walls, torch, lamp, wall } = setup();
    walls.selectSegment(wall);
    walls.selectLight(torch, true);
    walls.selectLight(lamp, true);
    walls.deleteSelected();
    const { lights, walls: left } = store.getState().objects;
    expect(Object.keys(lights)).toEqual([]);
    expect(Object.keys(left)).toEqual([]);
    expect(store.getState().selectedIds).toEqual([]);
  });

  it('stops following the store once destroyed', () => {
    const { store, walls, shown, torch } = setup();
    walls.destroy();
    store.getState().setSelection([torch]);
    expect(shown).not.toHaveBeenCalled();
  });
});
