import { afterEach, expect, it } from 'vitest';
import { createFigureFinder, type FigureFinder } from '../../../src/cutOut/figure/figureFinder';
import type { Kernels } from '../../../src/cutOut/figure/network/kernels';
import { createGlKernels } from '../../../src/cutOut/figure/webgl/glKernels';
import type { Mask } from '../../../src/cutOut/cutOut';
import { drawnBeast, drawnScene, likeness, SCENE_FRAMED } from './drawnScene';

/** The network's shaders against its kernels on the processor, and a graphics context that goes in the middle of the work. */

const loadModel = async (): Promise<Uint8Array> => new Uint8Array(await (await fetch(new URL('../../../models/figure.bin', import.meta.url))).arrayBuffer());
const scene = drawnScene();
const STROKES = [{ keep: false, radius: 5, points: [335, 140] }];
let finder: FigureFinder | null = null;
afterEach(() => finder?.dispose());

/** The furthest two masks lie apart in a pixel, of 255. */
const apart = (a: Mask, b: Mask): number => a.data.reduce((most, value, i) => Math.max(most, Math.abs(value - (b.data[i] ?? NaN))), 0);

async function answers(made: FigureFinder): Promise<readonly [Mask, Mask]> {
  const figure = made.prepare(scene, SCENE_FRAMED);
  return [await figure.mask(), await figure.steer(STROKES)];
}

it('finds the same figure on the card as on the processor, to a few levels of 255', async () => {
  let cards = 0;
  finder = createFigureFinder({ loadModel, onCard: (model) => {
    cards++;
    return createGlKernels(model, { software: true });
  } });
  const onCard = await answers(finder);
  finder.dispose();
  finder = createFigureFinder({ loadModel, onCard: () => null });
  const onProcessor = await answers(finder);
  expect(cards).toBe(1);
  expect(likeness(onCard[0], drawnBeast())).toBeGreaterThan(0.93);
  onCard.forEach((mask, index) => expect(apart(mask, onProcessor[index]!)).toBeLessThanOrEqual(3));
});

it('finds it with sixteen bits to a number, all that some cards draw to', async () => {
  finder = createFigureFinder({ loadModel, onCard: (model) => createGlKernels(model, { software: true, half: true }) });
  const [mask] = await answers(finder);
  expect(likeness(mask, drawnBeast())).toBeGreaterThan(0.93);
});

it('goes on with another context after the first was lost between two strokes', async () => {
  const cards: Kernels[] = [];
  finder = createFigureFinder({ loadModel, onCard: (model) => {
    const card = createGlKernels(model, { software: true });
    if (card) cards.push(card);
    return card;
  } });
  const figure = finder.prepare(scene, SCENE_FRAMED);
  const [before] = [await figure.mask()];
  cards[0]?.dispose();
  const after = await figure.steer(STROKES);
  expect(cards).toHaveLength(2);
  expect([(before.data[140 * scene.width + 335] ?? 0) > 127, after.data[140 * scene.width + 335]]).toEqual([true, 0]);
});
