import { openFigureModel, type FigureModel } from './network/figureModel';
import { encodeImage, type ImageFeatures } from './network/imageEncoder';
import { ContextLost, type Kernels, type Tensor } from './network/kernels';
import { createMaskDecoder, type MaskDecoder } from './network/maskDecoder';
import { createWasmKernels } from './wasm/wasmKernels';
import { createGlKernels } from './webgl/glKernels';

/** The network ready to work: on the graphics card where there is one that does, else on the processor. */

export interface EngineOptions {
  /** The model's bytes (`network/figureModel.ts`); asked for when the first picture comes, and again after a rest. */
  readonly loadModel: () => Promise<Uint8Array>;
  /** Makes the graphics card's kernels, `null` where there is none to use; `half` where memory may have been short. Tests give their own. */
  readonly onCard?: (model: FigureModel, options: { readonly half: boolean }) => Kernels | null;
}

/** How often a card may be lost (sleep, a driver's reset, too little memory) before the processor takes over. */
const MOST_LOSSES = 2;

export class FigureEngine {
  private model: Promise<FigureModel> | null = null;
  private card: Kernels | null = null;
  private readonly cardOf = new WeakMap<MaskDecoder, Kernels>();
  private losses = 0;
  /** There is no card, or it does not do this work. */
  private refused = false;
  private ended = false;

  constructor(private readonly options: EngineOptions) {}

  /** Encodes the network's picture (`FigureView.pixels`) and answers of it from then on. */
  async decoderFor(pixels: Float32Array): Promise<MaskDecoder> {
    if (this.ended) throw new Error('The figure finder was closed.');
    this.model ??= this.options.loadModel().then(openFigureModel);
    const model = await this.model.catch((error: unknown) => {
      this.model = null;
      throw error;
    });
    while (!this.refused && this.losses < MOST_LOSSES) {
      this.card ??= (this.options.onCard ?? createGlKernels)(model, { half: this.losses > 0 });
      const { card } = this;
      if (!card) break;
      try {
        const decoder = createMaskDecoder(card, model, await encodeImage(card, pixels));
        card.rest();
        this.cardOf.set(decoder, card);
        return decoder;
      } catch (error: unknown) {
        this.failed(card, error);
      }
    }
    this.refused = this.card === null && this.losses < MOST_LOSSES;
    return onProcessor(model, pixels);
  }

  /** `decoder` failed. Says whether another may do better: what a card holds can vanish, what the processor holds cannot. */
  gaveUpOn(decoder: MaskDecoder, error: unknown): boolean {
    const card = this.cardOf.get(decoder);
    if (card) this.failed(card, error);
    return card !== undefined;
  }

  /** What `card` held is gone. One that fails otherwise than by being taken away is not asked again. */
  private failed(card: Kernels, error: unknown): void {
    card.dispose();
    if (this.card !== card) return;
    this.card = null;
    if (error instanceof ContextLost) this.losses++;
    else {
      this.refused = true;
      console.warn('Atlas Books finds figures on the processor: the graphics card failed.', error);
    }
  }

  /** Lets go of the card and the model until the next picture. */
  rest(): void {
    this.card?.dispose();
    this.card = null;
    this.model = null;
    this.losses = 0;
  }

  dispose(): void {
    this.ended = true;
    this.rest();
  }
}

/** Encoding takes ten times the memory of answering, and a WebAssembly memory never shrinks: a second one answers. */
async function onProcessor(model: FigureModel, pixels: Float32Array): Promise<MaskDecoder> {
  const large = await createWasmKernels(model);
  const { embedding, early } = await encodeImage(large, pixels);
  const small = await createWasmKernels(model);
  const moved = async (x: Tensor): Promise<Tensor> => small.input(await large.read(x), x.width, x.height, x.channels);
  const features: ImageFeatures = { embedding: await moved(embedding), early: await moved(early) };
  large.dispose();
  return createMaskDecoder(small, model, features);
}
