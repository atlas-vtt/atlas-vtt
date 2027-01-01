import { describe, expect, it } from 'vitest';
import { pixelsOfView, viewAround } from '../../../src/cutOut/figure/figureView';
import { openFigureModel } from '../../../src/cutOut/figure/network/figureModel';
import { encodeImage } from '../../../src/cutOut/figure/network/imageEncoder';
import { createMaskDecoder } from '../../../src/cutOut/figure/network/maskDecoder';
import { createWasmKernels } from '../../../src/cutOut/figure/wasm/wasmKernels';
import { readFigureModel } from '../../../vite/figureModel.mts';
import { drawnScene, SCENE_FRAMED } from './drawnScene';
import { REFERENCE } from './referenceMasks';

/** The network as the plugin runs it against the same network in PyTorch, on a drawn picture. */

const numbers = (text: string): number[] => text.split(' ').map(Number);
const sampled = (logits: Float32Array): number[] => Array.from({ length: 256 }, (_, i) => logits[(8 + 16 * Math.floor(i / 16)) * 256 + 8 + 16 * (i % 16)] ?? NaN);

/** The furthest two rows of logits, some -30 to 30, lie apart. */
const apart = (logits: Float32Array, reference: string): number => {
  const expected = numbers(reference);
  return Math.max(...sampled(logits).map((value, i) => Math.abs(value - (expected[i] ?? NaN))));
};
/** The reference is written to two decimals. */
const WITHIN = 0.1;

describe('the network that finds figures', () => {
  it('answers as PyTorch does, of a square and of a mask', async () => {
    const model = openFigureModel(readFigureModel());
    const kernels = await createWasmKernels(model);
    const scene = drawnScene();
    const view = viewAround(scene, SCENE_FRAMED);
    const network = createMaskDecoder(kernels, model, await encodeImage(kernels, pixelsOfView(scene, view)));
    const [x0, y0, x1, y1] = view.framed;
    const middle = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, figure: true };

    const first = await network.answer({ points: [middle], box: view.framed, mask: null });
    expect(apart(first.sure, REFERENCE.plain[0])).toBeLessThan(WITHIN);
    first.readings.forEach(({ logits, quality }, index) => {
      expect(apart(logits, REFERENCE.plain[index + 1] ?? '')).toBeLessThan(WITHIN);
      expect(quality).toBeCloseTo(REFERENCE.quality[index + 1] ?? NaN, 2);
    });
    expect(apart(first.fine, REFERENCE.fine)).toBeLessThan(WITHIN);

    const second = await network.answer({ points: [middle, { x: 150, y: 850, figure: false }], box: null, mask: first.fine.map((logit) => Math.min(32, Math.max(-32, logit))) });
    expect(apart(second.sure, REFERENCE.again)).toBeLessThan(WITHIN);
    expect(apart(second.fine, REFERENCE.againFine)).toBeLessThan(WITHIN);
  });
});
