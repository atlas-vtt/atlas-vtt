import { afterAll, describe, expect, it } from 'vitest';
import { createFigureFinder } from '../../../src/cutOut/figure/figureFinder';
import { readFigureModel } from '../../../vite/figureModel.mts';
import { drawnBeast, drawnScene, likeness } from './drawnScene';

/** A creature pointed at, with the network that ships, on the processor. */

const finder = createFigureFinder({ loadModel: () => Promise.resolve(readFigureModel()), onCard: () => null });
afterAll(() => finder.dispose());
const scene = drawnScene();
const beast = drawnBeast();

describe('pointing at a creature in a painting', () => {
  it.each([['its body', 240, 225], ['its head', 335, 142], ['a leg', 170, 310]])('finds all of it from %s', async (_where, x, y) => {
    const figures = await finder.pointed(scene, { x, y });
    expect(likeness(await figures!.mask(0), beast)).toBeGreaterThan(0.9);
  });

  it('has other meanings of the place to offer, each once', async () => {
    const figures = (await finder.pointed(scene, { x: 335, y: 142 }))!;
    expect(figures.count).toBeGreaterThan(1);
    const other = await figures.mask(1);
    expect(likeness(other, beast)).toBeLessThan(0.8);
    expect(figures.mask(1)).toBe(figures.mask(1));
    await expect(figures.mask(figures.count)).rejects.toThrow(RangeError);
  });

  it('finds nothing on a block of print', async () => {
    const column = Array.from({ length: 8 }, (_, line) => [10, 20 + line * 16, 120, 31 + line * 16] as const);
    expect(await finder.pointed(scene, { x: 60, y: 60 }, column)).toBeNull();
  });
});
