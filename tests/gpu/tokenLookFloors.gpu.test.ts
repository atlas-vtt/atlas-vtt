import '../setup/obsidianDom';
import { afterEach, expect, it, vi } from 'vitest';
import type { TokenEntity } from '../../src/app/types';
import type { LevelSurface } from '../../src/app/types/sceneLevelTypes';
import { installTestLooks, ownRing, PLAIN_LOOK, wingedRingPicture, type TestLooks } from '../helpers/lookFixtures';
import { LEVELS, openLevelsView, worldOf, type LevelsView } from '../helpers/levelsView';

vi.mock('events', async () => import('eventemitter3'));

/**
 * A token on the floor below, seen through an opening in the floor above, shows its wings in the opening and nothing of
 * them where the floor above lies over them.
 */

const MAP = 512;
const PANE = 256;
const SCALE = PANE / MAP;
const rect = (x: number, y: number, w: number, h: number): LevelSurface['polygon'] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

const views: LevelsView[] = [];
let looks: TestLooks | null = null;
afterEach(() => {
  while (views.length) views.pop()!.dispose();
  looks?.restore();
});

/** How many pixels of the frame, within world box (`x0`..`x1`, `y0`..`y1`), differ between two frames. */
function differIn(a: Uint8ClampedArray, b: Uint8ClampedArray, x0: number, x1: number, y0: number, y1: number): number {
  let count = 0;
  for (let sy = 0; sy < PANE; sy++) {
    for (let sx = 0; sx < PANE; sx++) {
      const { x, y } = worldOf(sx, sy, 1, SCALE, 0, 0);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const o = (sy * PANE + sx) * 4;
      if (Math.abs(a[o]! - b[o]!) + Math.abs(a[o + 1]! - b[o + 1]!) + Math.abs(a[o + 2]! - b[o + 2]!) > 6) count++;
    }
  }
  return count;
}

it('cuts the wings of a token below where the floor above covers them', async () => {
  looks = installTestLooks();
  looks.files.set('wings.png', wingedRingPicture('#ffdc00', 0.3));
  const view = await openLevelsView({ map: MAP, pane: PANE });
  views.push(view);
  const below = { id: 'below', kind: 'token', x: 150, y: 200, imagePath: 'below.png', level: 'ground', size: 1 } as TokenEntity;
  const viewer = { id: 'v', kind: 'token', x: 60, y: 60, imagePath: '', level: 'upper', vision: { enabled: true } } as TokenEntity;
  view.store.setState({
    mapLoaded: true, isMapLoading: false, levels: LEVELS, viewedLevel: 'upper',
    objects: { ...view.store.getState().objects, tokens: { v: viewer, below }, levelSurfaces: { hole: { id: 'hole', kind: 'level-surface', level: 'upper', open: true, polygon: rect(100, 100, 200, 200) } } },
  });
  view.store.getState().setSceneLighting({ enabled: true, ambient: 1 });
  await view.settle();
  const plain = await view.settledPlayerFrame(SCALE, 0, 0);
  looks.set('below', { ...PLAIN_LOOK, ring: ownRing('wings.png', { span: 3, opening: { x: 0, y: 0, radius: 0.3 } }) });
  // The wings' picture loads, the token below is drawn anew, and its level's picture with it.
  await expect.poll(async () => differIn(await view.settledPlayerFrame(SCALE, 0, 0), plain, 104, 296, 104, 296), { timeout: 10_000 }).toBeGreaterThan(400);
  const winged = await view.settledPlayerFrame(SCALE, 0, 0);
  // Left of the opening the wings lie under the floor above: nothing of them shows.
  expect(differIn(winged, plain, 0, 96, 104, 296)).toBe(0);
  expect(differIn(winged, plain, 104, 296, 304, MAP)).toBe(0);
});
