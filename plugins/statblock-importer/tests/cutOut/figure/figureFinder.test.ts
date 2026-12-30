import { afterAll, describe, expect, it } from 'vitest';
import { createFigureFinder, type PreparedFigure } from '../../../src/cutOut/figure/figureFinder';
import type { Mask } from '../../../src/cutOut/cutOut';
import type { Stroke } from '../../../src/cutOut/work/cutProtocol';
import { readFigureModel } from '../../../vite/figureModel.mts';
import { drawnBeast, drawnScene, likeness, SCENE_FRAMED, SCENE_WIDTH } from './drawnScene';

/** The whole way from a square to a corrected mask, on the processor, with the network that ships. */

// No mock: Vitest forgets a mock's calls before each test, and the model is loaded in the first.
let loads = 0;
const loadModel = (): Promise<Uint8Array> => {
  loads++;
  return Promise.resolve(readFigureModel());
};
const finder = createFigureFinder({ loadModel, onCard: () => null });
afterAll(() => finder.dispose());

const scene = drawnScene();
const beast = drawnBeast();
const at = (mask: Mask, x: number, y: number): number => mask.data[y * mask.width + x] ?? NaN;
const HEAD = [335, 140] as const;
const BODY = [240, 225] as const;
const SKY = [130, 100] as const;
const stroke = (keep: boolean, ...points: number[]): Stroke => ({ keep, radius: 5, points });
/** Pixels that count as the figure in one mask and not in the other. */
const changed = (from: Mask, to: Mask): { readonly added: number; readonly taken: number } => {
  let [added, taken] = [0, 0];
  from.data.forEach((value, i) => {
    const now = (to.data[i] ?? 0) > 127;
    if (now && value <= 127) added++;
    if (!now && value > 127) taken++;
  });
  return { added, taken };
};

const prepared: PreparedFigure = finder.prepare(scene, SCENE_FRAMED);

describe('finding the figure framed', () => {
  it('finds the beast in its scene, horn and legs and all, and looks for it once', async () => {
    const mask = await prepared.mask();
    expect([mask.width, mask.height]).toEqual([scene.width, scene.height]);
    expect(likeness(mask, beast)).toBeGreaterThan(0.93);
    expect(await prepared.mask()).toBe(mask);
  });

  it('takes away what a stroke says is not the figure, and adds nothing anywhere', async () => {
    const before = await prepared.mask();
    const after = await prepared.steer([stroke(false, ...HEAD)]);
    expect([at(after, ...HEAD), at(after, HEAD[0] - 12, HEAD[1] + 8)].map((value) => value > 127)).toEqual([false, false]);
    expect(at(after, ...BODY)).toBeGreaterThan(127);
    expect(changed(before, after).added).toBe(0);
  });

  it('adds what a stroke says is the figure, and takes nothing away', async () => {
    const before = await prepared.mask();
    const after = await prepared.steer([stroke(true, ...SKY)]);
    expect(at(after, ...SKY)).toBe(255);
    expect(changed(before, after).taken).toBe(0);
  });

  it('keeps every stroke where it was made, until a later one crosses it', async () => {
    const strokes = [stroke(false, ...HEAD), stroke(true, ...SKY), stroke(false, 180, 300, 180, 305)];
    const kept = await prepared.steer(strokes);
    expect([at(kept, ...HEAD), at(kept, ...SKY), at(kept, 180, 302)]).toEqual([0, 255, 0]);
    const crossed = await prepared.steer([...strokes, stroke(true, ...HEAD)]);
    expect([at(crossed, ...HEAD), at(crossed, ...SKY), at(crossed, 180, 302)]).toEqual([255, 255, 0]);
  });

  it('takes strokes back to the very mask before them', async () => {
    const one = await prepared.steer([stroke(false, ...HEAD)]);
    await prepared.steer([stroke(false, ...HEAD), stroke(true, ...SKY)]);
    expect(await prepared.steer([stroke(false, ...HEAD)])).toBe(one);
    expect(await prepared.steer([])).toBe(await prepared.mask());
  });

  it('comes to the same after many strokes taken back as where they were never made', async () => {
    const other = [stroke(false, 180, 300, 180, 305)];
    const fresh = await finder.prepare(scene, SCENE_FRAMED).steer(other);
    const used = finder.prepare(scene, SCENE_FRAMED);
    await used.steer([stroke(false, ...HEAD), stroke(true, ...SKY), stroke(true, ...HEAD), stroke(false, ...SKY)]);
    expect((await used.steer(other)).data).toEqual(fresh.data);
  });

  it('follows a stroke past what it looked at first', async () => {
    const corner = [12, 390] as const;
    const after = await prepared.steer([stroke(true, ...corner)]);
    expect([at(after, ...corner), at(after, ...BODY)].map((value) => value > 127)).toEqual([true, true]);
  });

  it('corrects an outline the book has, and leaves it to the pixel where nothing changed', async () => {
    const stored: Mask = { width: scene.width, height: scene.height, data: beast.map((value, i) => (value ? 255 - (i % 3) : 0)) };
    const after = await prepared.steer([stroke(false, ...HEAD)], stored);
    expect(at(after, ...HEAD)).toBe(0);
    const legs = 290 * SCENE_WIDTH;
    expect(after.data.subarray(legs)).toEqual(stored.data.subarray(legs));
  });

  it('finds the beast beside a column of print the square is centred on, and none of the column', async () => {
    const column = Array.from({ length: 16 }, (_, line) => [4, 80 + line * 16, 140, 91 + line * 16] as const);
    const mask = await finder.prepare(scene, [0, 80, 260, 340], column).mask();
    expect(likeness(mask, beast)).toBeGreaterThan(0.9);
    expect(at(mask, 60, 200)).toBeLessThan(128);
  });

  it('asks for the model once', () => {
    expect(loads).toBe(1);
  });
});
