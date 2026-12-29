// @vitest-environment jsdom
import { Container, type Graphics } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { genericLight } from '../mocks/lights';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { WallInteraction } from '../../src/app/pixi/vision/WallInteraction';
import { WallRenderer } from '../../src/app/pixi/vision/WallRenderer';

interface Shown { store: ViewAtlasStore; walls: WallInteraction; renderer: WallRenderer; torch: string; wall: string; draws: () => number }

/** The lighting tool's walls on screen over a map with a torch and one wall, with their drawings counted. */
function shownWalls(): Shown {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `wall-redraws-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  const torch = store.getState().addObject('lights', { x: 100, y: 100, emission: { ...genericLight('torch'), kind: 'torch' } });
  const wall = store.getState().addObject('walls', { p1: { x: 0, y: 0 }, p2: { x: 0, y: 200 }, type: 'solid' });
  const viewport = Object.assign(new Container(), { screenWidth: 1000, screenHeight: 800, options: {} }) as unknown as Viewport;
  const renderer = new WallRenderer(viewport, store);
  const walls = new WallInteraction(store, renderer);
  renderer.getContainer().visible = true;
  renderer.forceRedraw();
  const lines = vi.spyOn(renderer.getContainer().children[0] as Graphics, 'clear');
  return { store, walls, renderer, torch, wall, draws: () => lines.mock.calls.length };
}

/** The colour the wall's line is drawn in. */
const lineColor = (renderer: WallRenderer): unknown => {
  const [stroke] = (renderer.getContainer().children[0] as Graphics).context.instructions;
  return stroke?.action === 'stroke' ? stroke.data.style.color : undefined;
};

describe('when the wall editor draws its walls anew', () => {
  beforeEach(() => { vi.stubGlobal('activeDocument', document); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('leaves them alone while a light is pressed and dragged', () => {
    const { store, walls, torch, draws } = shownWalls();
    walls.selectLight(torch, false);
    for (let x = 101; x <= 110; x++) store.getState().patchObject('lights', torch, { x });
    expect(store.getState().objects.lights[torch]).toMatchObject({ x: 110 });
    expect(draws()).toBe(0);
  });

  it('draws them once for each change of a wall', () => {
    const { store, renderer, wall, draws } = shownWalls();
    store.getState().patchObject('walls', wall, { p2: { x: 50, y: 200 } });
    expect(draws()).toBe(1);
    expect((renderer.getContainer().children[0] as Graphics).bounds.maxX).toBeGreaterThanOrEqual(50);
  });

  it('shows a wall as selected, and lets go of it when a light is pressed', () => {
    const { walls, renderer, torch, wall } = shownWalls();
    const plain = lineColor(renderer);
    walls.selectWallChain(wall, false);
    expect(lineColor(renderer)).not.toBe(plain);
    walls.selectLight(torch, false);
    expect(lineColor(renderer)).toBe(plain);
  });
});
