import { Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REST_MS } from '../../src/app/pixi/viewCulling/ViewRest';
import type { TokenEntity } from '../../src/app/types';
import { differing, openCullingScene, type CullingScene } from '../helpers/cullingScene';
import { seededRandom } from '../helpers/randomFog';

vi.mock('events', async () => import('eventemitter3'));

const SIZE = 256;
const WORLD = { width: 3000, height: 3000 };

/** In how many bytes the canvas as drawn now differs from the canvas drawn with nothing left out. */
function bothWays(s: CullingScene): number {
  s.app.renderer.render(s.app.stage);
  const culled = s.canvasPixels();
  const whole = s.withoutCulling(() => {
    s.app.renderer.render(s.app.stage);
    return s.canvasPixels();
  });
  return differing(culled, whole);
}

const rest = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, REST_MS + 60));

/** Zooms the camera to `zoom` around (`x`, `y`); `wheel` tells the view of it, as a wheel's zoom does, so a selected token's UI follows. */
function zoomTo(s: CullingScene, zoom: number, x: number, y: number, wheel: boolean): void {
  const viewport = s.view.getViewportInstance()!;
  viewport.setZoom(zoom, true);
  viewport.moveCenter(x, y);
  if (wheel) viewport.emit('zoomed', { viewport, type: 'wheel' });
}

async function tokensDrawn(s: CullingScene, ids: string[]): Promise<void> {
  await expect.poll(() => {
    s.frames(2);
    const sprites = s.view.getTokenRenderer()?.getTokenSprites() ?? {};
    return ids.every((id) => sprites[id] instanceof Container);
  }, { timeout: 60_000, interval: 50 }).toBe(true);
}

describe('a selected token, whose UI keeps its size on screen, and the culler', () => {
  const scenes: CullingScene[] = [];
  afterEach(() => {
    while (scenes.length) scenes.pop()!.close();
  });

  for (const wheel of [false, true]) {
    it(`draws the name of a selected token beside the view into it in the frame of a zoom in${wheel ? ' its UI follows' : ''}, as without a culler`, async () => {
      const s = await openCullingScene({ size: SIZE, tokens: 0, pins: 0, world: WORLD });
      scenes.push(s);
      const token = { x: 1000, y: 1500 };
      const hero = { id: 'hero', kind: 'character', imagePath: '', size: 1, ...token, name: 'Elowen of the Ninth Gate', ringColor: '#e93147' } as TokenEntity;
      const other = { id: 'other', kind: 'character', imagePath: '', size: 1, x: 2800, y: 200, name: 'Dorn', ringColor: '#3a7bd5' } as TokenEntity;
      s.store.getState().addTokens([hero, other]);
      await tokensDrawn(s, ['hero', 'other']);
      // Drawn a while ago, as on a scene loaded earlier: only the selection changes the tokens' UI from here
      for (let i = 0; i < 4; i++) {
        s.frames(6);
        await rest();
      }
      s.store.getState().setSelection(['hero', 'other']);
      const found: string[] = [];
      // The view's left edge `gap` world pixels right of the token's centre, the view 1,024 world pixels wide
      for (const gap of [60, 90, 120, 150, 180]) {
        zoomTo(s, 0.08, 1500, 1500, wheel);
        s.frames(30);
        await rest();
        s.frames(2);
        zoomTo(s, 0.25, token.x + gap + SIZE / 0.25 / 2, token.y, wheel);
        s.frames(1);
        const inZoom = bothWays(s);
        await rest();
        s.frames(2);
        const atRest = bothWays(s);
        if (inZoom || atRest) found.push(`view edge ${gap} px from the token: ${inZoom} bytes differ in the zoom, ${atRest} at rest`);
      }
      expect(found).toEqual([]);
    }, 300_000);
  }

  it('draws every frame as without a culler through zooms in and out with a third of the tokens selected', async () => {
    const s = await openCullingScene({ size: SIZE, tokens: 160, pins: 0, world: WORLD });
    scenes.push(s);
    s.store.getState().setSelection(s.ids.filter((_, i) => i % 3 === 0));
    s.frames(30);
    const random = seededRandom(37);
    const found: string[] = [];
    for (let round = 0; round < 8; round++) {
      const wheel = round % 2 === 1;
      zoomTo(s, 0.08, 1500, 1500, wheel);
      s.frames(2);
      await rest();
      s.frames(2);
      let x = 300 + random() * 2400, y = 300 + random() * 2400;
      const factor = 1.15 + random() * 0.6;
      const end = 0.6 + random() * 2.4;
      for (let zoom = 0.08; zoom <= end; zoom *= factor) {
        zoomTo(s, zoom, x, y, wheel);
        s.frames(1);
        const d = bothWays(s);
        if (d) found.push(`round ${round} zoom ${zoom.toFixed(3)} at ${x.toFixed(0)},${y.toFixed(0)}: ${d} bytes differ`);
        const what = random();
        if (what < 0.3) {
          x += (random() - 0.5) * (SIZE / zoom) * 0.6;
          y += (random() - 0.5) * (SIZE / zoom) * 0.6;
          zoomTo(s, zoom, x, y, false);
        } else if (what < 0.6) {
          // A zoom out inside the drawn area: what keeps its size on screen grows in the world
          zoomTo(s, zoom / (1.05 + random() * 0.5), x, y, wheel);
        } else {
          continue;
        }
        s.frames(1);
        const after = bothWays(s);
        if (after) found.push(`round ${round} after zoom ${zoom.toFixed(3)} (${what < 0.3 ? 'pan' : 'zoom out'}): ${after} bytes differ`);
      }
      await rest();
      s.frames(2);
      const d = bothWays(s);
      if (d) found.push(`round ${round} at rest: ${d} bytes differ`);
    }
    expect(found).toEqual([]);
  }, 900_000);
});
