import { RenderTexture, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FOG_EDGE, HARD_FOG_EDGE, type FogEdge } from '../../src/app/fog/fogEdge';
import type { FogOperation } from '../../src/app/types/fogTypes';
import { getHistoryStore } from '../../src/app/stores/history';
import { fogScenes } from '../helpers/fogCoverageScene';

/**
 * The fog's texture takes only the part of its canvas a change reaches. Through strokes under way,
 * strokes given up, edits and undo, the texture holds exactly what the canvas does, which a texture
 * taken whole would.
 */
const { scene } = fogScenes();
type Scene = Awaited<ReturnType<typeof scene>>;

const MAP = { x: 0, y: 0, width: 128, height: 128 };
const COVER = { all: { id: 'all', kind: 'fog', timestamp: 1, type: 'rectangle', isErasing: false, x: 0, y: 0, width: 128, height: 128 } } as const;
const escape = (): boolean => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

async function fogScene(fog: Record<string, FogOperation>, edge: FogEdge): Promise<Scene> {
  const s = await scene(fog);
  s.showMapImage(MAP);
  s.fog.setEdge(edge);
  return s;
}

function fogSprite(s: Scene): Sprite {
  const [picture] = s.fog.getPlayerViewLayers();
  if (!(picture?.layer instanceof Sprite)) throw new Error('The fog\'s first layer is no sprite');
  return picture.layer;
}

/** How many texels of the fog's texture hold another coverage than its canvas does at that pixel. */
function staleTexels(s: Scene): number {
  const { texture } = fogSprite(s);
  const canvas = texture.source.resource as HTMLCanvasElement;
  const drawn = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  const target = RenderTexture.create({ width: canvas.width, height: canvas.height });
  s.app.renderer.render({ container: new Sprite(texture), target, clear: true, clearColor: [0, 0, 0, 0] });
  const held = s.app.renderer.extract.pixels({ target }).pixels;
  target.destroy(true);
  expect(held.length).toBe(drawn.length);
  let stale = 0;
  for (let i = 3; i < drawn.length; i += 4) if (drawn[i] !== held[i]) stale++;
  return stale;
}

describe.each([['a hard edge', HARD_FOG_EDGE], ['a crackled edge', DEFAULT_FOG_EDGE], ['a wide soft edge', { style: 'soft', width: 40 } satisfies FogEdge]] as const)('the fog\'s texture taken in parts, with %s', (_name, edge) => {
  it('holds what its canvas holds through strokes under way, a stroke given up, an edit at the map\'s edge and an undo', async () => {
    const s = await fogScene({ ...COVER }, edge);
    // The texture is on the GPU before anything changes
    s.rgba();
    expect(staleTexels(s)).toBe(0);
    s.store.getState().setFogTool({ shape: 'brush', brushSize: 10 });
    s.store.getState().setActiveTool('eraser');
    s.pointer('pointerdown', 30, 40);
    for (const x of [40, 50, 60, 70]) {
      s.pointer('pointermove', x, 40 + (x % 20));
      expect(staleTexels(s)).toBe(0);
    }
    s.pointer('pointerup', 70, 40);
    await Promise.resolve();
    expect(staleTexels(s)).toBe(0);

    s.store.getState().setActiveTool('fog');
    s.store.getState().setFogTool({ shape: 'rectangle' });
    s.pointer('pointerdown', 50, 30);
    s.pointer('pointermove', 90, 70);
    expect(staleTexels(s)).toBe(0);
    escape();
    expect(staleTexels(s)).toBe(0);

    s.store.getState().setActiveTool('eraser');
    s.store.getState().setFogTool({ shape: 'brush', brushSize: 16 });
    s.pointer('pointerdown', 120, 100);
    s.pointer('pointermove', 126, 120);
    s.pointer('pointerup', 126, 120);
    await Promise.resolve();
    expect(staleTexels(s)).toBe(0);

    getHistoryStore(s.store)!.getState().undo();
    expect(staleTexels(s)).toBe(0);
  });
});
