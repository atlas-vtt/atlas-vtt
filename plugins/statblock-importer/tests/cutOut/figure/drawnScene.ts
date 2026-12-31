import type { RenderedImage } from '../../../src/source/pdfTypes';
import type { Framed, Mask } from '../../../src/cutOut/cutOut';

/**
 * A painted scene drawn for tests: a red beast with four legs, a neck and a pale horn before hills and a sky, with
 * strokes of a brush over all of it, so no flood of one colour finds the beast. Whole numbers only: it is the same on
 * every machine, and in the picture the reference masks were made of (`referenceMasks.ts`).
 */
export const SCENE_WIDTH = 480;
export const SCENE_HEIGHT = 400;
export const SCENE_FRAMED: Framed = [110, 70, 390, 350];

const inEllipse = (x: number, y: number, cx: number, cy: number, rx: number, ry: number): boolean => ((x - cx) * ry) ** 2 + ((y - cy) * rx) ** 2 <= (rx * ry) ** 2;

function isBeast(x: number, y: number): boolean {
  return inEllipse(x, y, 240, 225, 85, 45)
    || inEllipse(x, y, 335, 140, 34, 24)
    || (y >= 140 && y <= 225 && Math.abs(x * 20 - 5900 - (225 - y) * 9) <= 360)
    || (y >= 240 && y <= 330 && [170, 205, 275, 305].some((leg) => Math.abs(x - leg) <= 10))
    || isHorn(x, y);
}

const isHorn = (x: number, y: number): boolean => y >= 85 && y <= 122 && Math.abs(x - 345 - Math.trunc((122 - y) / 3)) * 5 <= y - 85;

function colourAt(x: number, y: number): readonly [number, number, number] {
  const stroke = ((x * 7 + y * 13) % 23) - 11 + ((x * y) % 17) - 8;
  if (isHorn(x, y)) return [225 + stroke, 215 + stroke, 180 + stroke];
  if (isBeast(x, y)) return [165 + stroke - Math.trunc((y - 200) / 4), 55 + stroke, 45 + stroke];
  const hill = 250 + Math.trunc(((x - 200) * (x - 200)) / 900);
  if (y > hill) return [70 + stroke, 105 + stroke - Math.trunc((y - hill) / 3), 60 + stroke];
  return [120 + stroke + Math.trunc(y / 6), 150 + stroke + Math.trunc(y / 8), 190 + stroke];
}

export function drawnScene(): RenderedImage {
  const rgba = new Uint8ClampedArray(SCENE_WIDTH * SCENE_HEIGHT * 4);
  for (let y = 0; y < SCENE_HEIGHT; y++) for (let x = 0; x < SCENE_WIDTH; x++) rgba.set([...colourAt(x, y), 255], (y * SCENE_WIDTH + x) * 4);
  return { width: SCENE_WIDTH, height: SCENE_HEIGHT, rgba };
}

export function drawnBeast(): Uint8Array {
  return Uint8Array.from({ length: SCENE_WIDTH * SCENE_HEIGHT }, (_, i) => (isBeast(i % SCENE_WIDTH, Math.floor(i / SCENE_WIDTH)) ? 1 : 0));
}

/** What the mask and the beast share of all that either holds. */
export function likeness(mask: Mask, beast: Uint8Array): number {
  let shared = 0;
  let either = 0;
  mask.data.forEach((value, i) => {
    const found = value > 127;
    const drawn = beast[i] === 1;
    if (found && drawn) shared++;
    if (found || drawn) either++;
  });
  return shared / either;
}
