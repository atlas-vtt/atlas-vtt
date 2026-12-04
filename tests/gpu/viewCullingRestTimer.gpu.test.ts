import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewCuller } from '../../src/app/pixi/viewCulling/ViewCuller';
import { REST_MS, restClock } from '../../src/app/pixi/viewCulling/ViewRest';
import type { Box } from '../../src/app/vision/polygonBounds';
import { openCullingScene, type CullingScene } from '../helpers/cullingScene';

vi.mock('events', async () => import('eventemitter3'));

const WHOLE: Box = { minX: 0, minY: 0, maxX: 4000, maxY: 4000 };
const CLOSE: Box = { minX: 1000, minY: 1000, maxX: 1400, maxY: 1400 };
/** 60 px left of the close view: outside its tight sliver (20 px), inside its margin (200 px). */
const BESIDE: Box = { minX: 920, minY: 1190, maxX: 940, maxY: 1210 };

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Zooms the real culler on the real rest clock in `trials` times, in Chromium's timers, and counts
 * how often the margin is not back 600 ms later, the render the clock asks for run by `schedule`.
 */
async function stuck(trials: number, schedule: (render: () => void) => void): Promise<number> {
  let count = 0;
  for (let trial = 0; trial < trials; trial++) {
    let camera = WHOLE;
    const culler: ViewCuller = new ViewCuller(() => ({ camera, players: null }), restClock(() => schedule(() => culler.refresh())));
    const kind = culler.track({
      drawnIn: 'pictures',
      touching: (box) => (box.maxX >= BESIDE.minX && box.minX <= BESIDE.maxX && box.maxY >= BESIDE.minY && box.minY <= BESIDE.maxY ? ['beside'] : []),
      keys: () => ['beside'],
      cull: () => undefined,
    });
    culler.refresh();
    await wait(REST_MS + 50 + Math.random() * 20);
    culler.refresh();
    camera = CLOSE;
    culler.refresh();
    expect(kind.shows('beside')).toBe(false);
    await wait(600);
    if (!kind.shows('beside')) count++;
    culler.destroy();
  }
  return count;
}

describe('the render that lays the margin back after a zoom in, on a browser\'s timers', () => {
  const scenes: CullingScene[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    while (scenes.length) scenes.pop()!.close();
  });

  it('lays it every time when the render comes on the display frame after the timer, as the view\'s scheduler renders', async () => {
    expect(await stuck(120, (render) => requestAnimationFrame(render))).toBe(0);
  }, 300_000);

  it('lays it every time when the render comes in the timer\'s own task', async () => {
    expect(await stuck(40, (render) => render())).toBe(0);
  }, 300_000);

  it('leaves no timer of its own running once the view closes while it waits for rest', async () => {
    const s = await openCullingScene({ size: 256, tokens: 40, pins: 0, world: { width: 3000, height: 3000 } });
    const viewport = s.view.getViewportInstance()!;
    viewport.setZoom(0.08, true);
    viewport.moveCenter(1500, 1500);
    s.frames(2);
    await wait(REST_MS + 50);
    s.frames(2);
    const armed = new Map<number, number>();
    const set = window.setTimeout.bind(window);
    vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
      const id = set(() => {
        armed.delete(id);
        run();
      }, ms);
      armed.set(id, ms ?? 0);
      return id;
    }) as typeof window.setTimeout);
    const clear = window.clearTimeout.bind(window);
    vi.spyOn(window, 'clearTimeout').mockImplementation((id?: number) => {
      if (id !== undefined) armed.delete(id);
      clear(id);
    });
    viewport.setZoom(0.6, true);
    viewport.moveCenter(700, 800);
    s.frames(1);
    const waiting = [...armed.entries()].filter(([, ms]) => ms > 0 && ms <= REST_MS);
    expect(waiting.length).toBeGreaterThan(0);
    s.close();
    for (const [id] of waiting) expect(armed.has(id)).toBe(false);
  });
});
