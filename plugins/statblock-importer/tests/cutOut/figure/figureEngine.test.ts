import { describe, expect, it, vi } from 'vitest';
import { FigureEngine } from '../../../src/cutOut/figure/figureEngine';
import { pixelsOfView, viewAround } from '../../../src/cutOut/figure/figureView';
import { openFigureModel, type FigureModel } from '../../../src/cutOut/figure/network/figureModel';
import { ContextLost, type Kernels, type Tensor } from '../../../src/cutOut/figure/network/kernels';
import type { MaskDecoder } from '../../../src/cutOut/figure/network/maskDecoder';
import { createWasmKernels } from '../../../src/cutOut/figure/wasm/wasmKernels';
import { readFigureModel } from '../../../vite/figureModel.mts';
import { drawnScene, SCENE_FRAMED } from './drawnScene';

/** What happens when the graphics card is missing, is lost or gives nothing. The cards here compute on the processor. */

const model = openFigureModel(readFigureModel());
const scene = drawnScene();
const view = viewAround(scene, SCENE_FRAMED);
const pixels = pixelsOfView(scene, view);
const asked = { points: [], box: view.framed, mask: null };
const loadModel = (): Promise<Uint8Array> => Promise.resolve(readFigureModel());

interface Card extends Kernels {
  readonly dispose: ReturnType<typeof vi.fn<() => void>>;
  /** What the next numbers read from the card end in. */
  failure: Error | null;
}

async function card(failure: Error | null): Promise<Card> {
  const kernels = await createWasmKernels(model);
  const made: Card = {
    ...kernels, kind: 'webgl2', failure, dispose: vi.fn(),
    read: (x: Tensor) => (made.failure ? Promise.reject(made.failure) : kernels.read(x)),
    // The first layer already tells of a card that is gone.
    input: (...numbers) => {
      if (made.failure) throw made.failure;
      return kernels.input(...numbers);
    },
  };
  return made;
}

const dealer = (cards: Card[]): ReturnType<typeof vi.fn<(model: FigureModel, options: { readonly half: boolean }) => Kernels | null>> => vi.fn(() => cards.shift() ?? null);
const fine = async (decoder: MaskDecoder): Promise<number> => (await decoder.answer(asked)).fine[100 * 256 + 128] ?? NaN;

describe('the network on a graphics card that fails', () => {
  it('asks a lost card for half the memory, and then the processor, for the same answer', async () => {
    const [first, second] = [await card(new ContextLost()), await card(new ContextLost())];
    const onCard = dealer([first, second]);
    const decoder = await new FigureEngine({ loadModel, onCard }).decoderFor(pixels);
    expect(onCard.mock.calls.map(([, options]) => options)).toEqual([{ half: false }, { half: true }]);
    expect([first.dispose, second.dispose].map((dispose) => dispose.mock.calls.length)).toEqual([1, 1]);
    const well = await new FigureEngine({ loadModel, onCard: () => null }).decoderFor(pixels);
    expect(await fine(decoder)).toBe(await fine(well));
  });

  it('starts anew after a card was lost with what it had seen', async () => {
    const [first, second] = [await card(null), await card(null)];
    const engine = new FigureEngine({ loadModel, onCard: dealer([first, second]) });
    const decoder = await engine.decoderFor(pixels);
    const answer = await fine(decoder);
    first.failure = new ContextLost();
    await expect(decoder.answer(asked)).rejects.toBe(first.failure);
    expect(engine.gaveUpOn(decoder, first.failure)).toBe(true);
    expect(await fine(await engine.decoderFor(pixels))).toBe(answer);
    expect(second.dispose).not.toHaveBeenCalled();
  });

  it('never again asks a card that gave no numbers, and says so once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const onCard = dealer([await card(new Error('no numbers')), await card(null)]);
    const engine = new FigureEngine({ loadModel, onCard });
    await engine.decoderFor(pixels);
    const decoder = await engine.decoderFor(pixels);
    expect(onCard).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(engine.gaveUpOn(decoder, new Error('the processor failed'))).toBe(false);
    warn.mockRestore();
  });

  it('asks for the model again after it could not be had, and for nothing once closed', async () => {
    const load = vi.fn(loadModel).mockRejectedValueOnce(new Error('no model'));
    const engine = new FigureEngine({ loadModel: load, onCard: () => null });
    await expect(engine.decoderFor(pixels)).rejects.toThrow('no model');
    engine.dispose();
    await expect(engine.decoderFor(pixels)).rejects.toThrow('closed');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
