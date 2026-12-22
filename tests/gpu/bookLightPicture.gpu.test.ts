import { expect, it } from 'vitest';
import { drawLights, type LightPicture } from '../../src/app/online/gm/book/lightPicture.ts';
import { FADE_POWER } from '../../src/app/lighting/lightingConstants';
import { groundLights, type GroundLight } from '../../src/app/online/gm/book/litGround.ts';

/** Reads the colour and alpha a picture of lights has at a place of the map. */
async function reading({ png, width, height }: LightPicture): Promise<(x: number, y: number) => number[]> {
  const bitmap = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  return (x, y) => [...context.getImageData(Math.floor((x / width) * bitmap.width), Math.floor((y / height) * bitmap.height), 1, 1).data];
}

/** A light of `intensity` at (300, 300) with nothing in its way. */
const lamp = (intensity: number, colour = '#ffffff'): GroundLight => ({
  colour, intensity, reach: { origin: { x: 300, y: 300 }, polygon: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 600 }, { x: 0, y: 600 }], bright: 150, dim: 300 },
});
/** The share of light a picture gives a place, as the page reads its alpha. */
const lightOf = async (lights: readonly GroundLight[], x = 300): Promise<number> => ((await reading((await drawLights(lights))!))(x, 300)[3]! / 255) ** FADE_POWER;

it('a light of half the strength gives half the light, in its bright range and past it', async () => {
  for (const x of [300, 480]) expect(await lightOf([lamp(0.3)], x) / await lightOf([lamp(0.6)], x)).toBeCloseTo(0.5, 1);
  // Past the bright radius a light falls to its dim range as at the table: its fade alone would leave 0.86 of it here.
  expect(await lightOf([lamp(0.8)], 480)).toBeLessThan(0.6 * await lightOf([lamp(0.8)]));
});

it('lights that meet brighten each other no more than the table lets them, however many they are', async () => {
  const one = await lightOf([lamp(0.5)]);
  const two = await lightOf([lamp(0.5), lamp(0.5)]);
  expect(two).toBeGreaterThan(1.1 * one);
  expect(two).toBeLessThan(1.35 * one);
  expect(await lightOf(Array.from({ length: 12 }, () => lamp(0.5)))).toBeLessThan(1.36 * one);
});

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
  const { width } = picture!;
  const at = await reading(picture!);
  const [red = 0, green = 0, , strength = 0] = at(500, 500);
  expect(strength).toBeGreaterThan(240);
  expect(red).toBeGreaterThan(green + 50);
  expect(at(370, 500)[3]).toBeLessThan(strength);
  expect(at(370, 500)[3]).toBeGreaterThan(20);
  expect(at(310, 310)[3]).toBe(0);
  // The picture ends where the light does: at the wall, past which nothing is lit.
  expect(width).toBeLessThan(601);
});
