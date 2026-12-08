import { afterEach, describe, expect, it, vi } from 'vitest';
import { REST_MS } from '../../src/app/pixi/viewCulling/ViewRest';
import { differing, openCullingScene, type CullingScene } from '../helpers/cullingScene';

vi.mock('events', async () => import('eventemitter3'));

const SIZE = 256;
const WORLD = { width: 3000, height: 3000 };

/** The canvas as drawn now, and as drawn with every item the culler left out drawn too. */
function bothWays(s: CullingScene): { culled: Uint8Array; whole: Uint8Array } {
  s.app.renderer.render(s.app.stage);
  const culled = s.canvasPixels();
  const whole = s.withoutCulling(() => {
    s.app.renderer.render(s.app.stage);
    return s.canvasPixels();
  });
  return { culled, whole };
}

describe('a map view zoomed in from the whole map', () => {
  const scenes: CullingScene[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    while (scenes.length) scenes.pop()!.close();
  });

  it('narrows tight around the view on the way in and lays the margin back once it rests, each frame as without a culler', async () => {
    const s = await openCullingScene({ size: SIZE, tokens: 120, pins: 40, world: WORLD });
    scenes.push(s);
    const viewport = s.view.getViewportInstance()!;
    viewport.setZoom(0.08, true);
    viewport.moveCenter(1500, 1500);
    s.frames(2);
    await new Promise((resolve) => setTimeout(resolve, REST_MS + 50));
    s.frames(2);
    expect(s.culledTokens()).toEqual([]);

    for (let zoom = 0.08; zoom <= 1.2; zoom *= 1.25) {
      viewport.setZoom(zoom, true);
      viewport.moveCenter(700, 800);
      s.frames(1);
      const { culled, whole } = bothWays(s);
      expect(differing(culled, whole)).toBe(0);
    }

    const tight = s.culledTokens().length;
    expect(tight).toBeGreaterThan(80);
    await new Promise((resolve) => setTimeout(resolve, REST_MS + 50));
    s.frames(2);
    expect(s.culledTokens().length).toBeLessThan(tight);
    const { culled, whole } = bothWays(s);
    expect(differing(culled, whole)).toBe(0);
  });
});
