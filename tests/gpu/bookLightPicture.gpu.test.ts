import { expect, it } from 'vitest';
import { drawLights } from '../../src/app/online/gm/book/lightPicture.ts';
import { groundLights } from '../../src/app/online/gm/book/litGround.ts';

it('a map\'s lights are drawn in their colour, fading to nothing at their reach and nowhere behind a wall', async () => {
  const picture = await drawLights(groundLights({
    levels: undefined,
    state: {
      grid: { type: 'square', size: 50 }, lighting: { enabled: true, ambient: 0 },
      objects: {
        walls: { w: { id: 'w', kind: 'wall', type: 'wall', p1: { x: 600, y: 0 }, p2: { x: 600, y: 1000 } } },
        lights: { on: { id: 'on', kind: 'light', x: 500, y: 500, emission: { bright: 10, dim: 20, color: '#ff0000', intensity: 1, animation: 'none' } } },
      },
    },
  }, null, { unitDistance: 5 }));
  const { png, width, height } = picture!;
  const bitmap = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  const at = (x: number, y: number): number[] => [...context.getImageData(Math.floor((x / width) * bitmap.width), Math.floor((y / height) * bitmap.height), 1, 1).data];
  const [red = 0, green = 0, , strength = 0] = at(500, 500);
  expect(strength).toBeGreaterThan(240);
  expect(red).toBeGreaterThan(green + 50);
  expect(at(370, 500)[3]).toBeLessThan(strength);
  expect(at(370, 500)[3]).toBeGreaterThan(20);
  expect(at(310, 310)[3]).toBe(0);
  // The picture ends where the light does: at the wall, past which nothing is lit.
  expect(width).toBeLessThan(601);
});
