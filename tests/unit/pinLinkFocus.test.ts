// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { Viewport } from 'pixi-viewport';
import type { EventSystem } from 'pixi.js';
import { MAX_ZOOM, MIN_ZOOM } from '../../src/app/pixi/zoomRange';

const leaves = vi.hoisted(() => ({ loadAtlasView: vi.fn(), openMapInView: vi.fn(async () => {}) }));
vi.mock('../../src/app/plugin/atlasLeaves', () => leaves);

import { focusLinkedPin } from '../../src/app/links/openAtlasLink';

const MAP_PATH = 'atlas-vtt/collections/c/scenes/Manor.atlasmap';
const PIN = { id: 'dining', x: 5775, y: 3375 };
const viewports: Viewport[] = [];

/** The Atlas view in the left half of a split, showing the scene zoomed out. */
function viewInHalfPane(): Viewport {
  const viewport = new Viewport({ screenWidth: 950, screenHeight: 1000, noTicker: true, events: { domElement: createEl('canvas') } as EventSystem });
  viewport.clampZoom({ minScale: MIN_ZOOM, maxScale: MAX_ZOOM });
  viewport.setZoom(0.16, true);
  viewport.moveCenter(3600, 3000);
  viewports.push(viewport);
  const state = { mapLoaded: true, isMapLoading: false, mapPath: MAP_PATH, levels: undefined, objects: { pins: { [PIN.id]: PIN } } };
  leaves.loadAtlasView.mockResolvedValue({
    getStore: () => ({ getState: () => state }),
    renderer: { getViewportInstance: () => viewport },
  });
  return viewport;
}

/** Runs the viewport's plugins as the ticker would, in steps of `ms`. */
const play = (viewport: Viewport, ms: number, steps: number): void => {
  for (let step = 0; step < steps; step++) viewport.update(ms);
};

afterEach(() => {
  viewports.splice(0).forEach((viewport) => viewport.destroy());
  vi.clearAllMocks();
});

it('glides to the pin at the zoom a pin link asks for', async () => {
  const viewport = viewInHalfPane();

  await focusLinkedPin({} as never, MAP_PATH, PIN.id);
  play(viewport, 50, 12);

  expect(viewport.scale.x).toBeCloseTo(2.5, 5);
  expect(viewport.center.x).toBeCloseTo(PIN.x, 3);
  expect(viewport.center.y).toBeCloseTo(PIN.y, 3);
});

it('still ends at that zoom when the pane widens on the way, as the note beside the map folds into it', async () => {
  const viewport = viewInHalfPane();

  await focusLinkedPin({} as never, MAP_PATH, PIN.id);
  play(viewport, 50, 3);
  viewport.resize(1900, 1000);
  play(viewport, 50, 12);

  expect(viewport.scale.x).toBeCloseTo(2.5, 5);
  expect(viewport.center.x).toBeCloseTo(PIN.x, 3);
});
