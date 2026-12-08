import { RenderTexture, Sprite, type Texture, type WebGLRenderer } from 'pixi.js';
import { FogCoverageCache } from '../../src/app/fog/FogCoverageCache';
import type { FogEdge } from '../../src/app/fog/fogEdge';
import { fogCanvasBounds } from '../../src/app/pixi/fog/fogBounds';
import { FogCanvasCompositor } from '../../src/app/pixi/fog/FogCanvasCompositor';
import { changedCanvasRect, changedFogBox } from '../../src/app/pixi/fog/fogChangedRect';
import type { FogPictureDeps } from '../../src/app/pixi/fog/FogPicture';
import type { FogOperation } from '../../src/app/types/fogTypes';

/** Every pixel's alpha of a canvas, row by row. */
export function canvasAlpha(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  return rgba.filter((_, i) => i % 4 === 3);
}

/** Every texel's alpha of a texture, as `renderer` reads it back. */
export function textureAlpha(renderer: WebGLRenderer, texture: Texture): Uint8ClampedArray {
  const { pixelWidth: width, pixelHeight: height } = texture.source;
  const target = RenderTexture.create({ width, height });
  const copy = new Sprite(texture);
  renderer.render({ container: copy, target, clear: true, clearColor: [0, 0, 0, 0] });
  const rgba = renderer.extract.pixels({ target }).pixels;
  target.destroy(true);
  copy.destroy();
  return rgba.filter((_, i) => i % 4 === 3);
}

/** How many texels of a canvas texture hold another alpha than its canvas does at that pixel. */
export function staleTexels(renderer: WebGLRenderer, texture: Texture): number {
  const drawn = canvasAlpha(texture.source.resource as HTMLCanvasElement);
  const held = textureAlpha(renderer, texture);
  if (held.length !== drawn.length) throw new Error('The texture is of another size than its canvas');
  return drawn.reduce((stale, alpha, i) => stale + (alpha === held[i] ? 0 : 1), 0);
}

type Fog = Readonly<Record<string, FogOperation>>;

export interface WholeFogCanvas {
  /** The alpha of every pixel of the fog drawn whole, with a stroke under way on it. */
  draw(fog: Fog, stroke?: FogOperation): Uint8ClampedArray;
  /** The largest difference between two whole drawings, `before` of `was` and `after` of `now`, outside the part of the canvas the change between them reaches. */
  flicker(was: Fog, now: Fog, before: Uint8ClampedArray, after: Uint8ClampedArray): number;
  destroy(): void;
}

/** The fog of a map drawn whole on a canvas of its own, as a `FogPicture` of that map sizes and blurs its canvas. */
export function wholeFogCanvas(map: { readonly width: number; readonly height: number }, edge: FogEdge, budget: FogPictureDeps['canvasBudget']): WholeFogCanvas {
  const mapRect = { x: 0, y: 0, width: map.width, height: map.height };
  const bounds = fogCanvasBounds(mapRect, undefined);
  const compositor = new FogCanvasCompositor(bounds, 0.5, new FogCoverageCache(), () => null, budget && { side: budget.fogCanvasSide, pixels: budget.fogCanvasPixels });
  compositor.setEdgeWidth(edge.width, () => mapRect);
  const { width, height } = compositor.getCanvas();
  const frame = { bounds, scale: compositor.getScale(), width, height, reach: edge.width + compositor.getGrowth(), map: mapRect };
  return {
    draw(fog, stroke) {
      compositor.composite(fog, stroke);
      return canvasAlpha(compositor.getCanvas());
    },
    flicker(was, now, before, after) {
      const box = changedFogBox(was, now);
      const rect = box && changedCanvasRect(box, frame);
      let most = 0;
      for (let i = 0; i < after.length; i++) {
        const x = i % width;
        const y = Math.floor(i / width);
        if (rect && x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) continue;
        most = Math.max(most, Math.abs(after[i]! - before[i]!));
      }
      return most;
    },
    destroy: () => compositor.destroy(),
  };
}
