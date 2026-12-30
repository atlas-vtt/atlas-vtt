import { constrainedDevice } from './deviceBudget';
import { openFigureModel, type FigureModel } from './network/figureModel';
import { encodeImage, type ImageFeatures } from './network/imageEncoder';
import { ContextLost, type Kernels, type Tensor } from './network/kernels';
import { createMaskDecoder, type MaskDecoder } from './network/maskDecoder';
import { createWasmKernels } from './wasm/wasmKernels';
import { WasmPool, type WasmHelperLike } from './wasm/wasmPool';
import { createGlKernels } from './webgl/glKernels';

/** The network ready to work: on the graphics card where there is one that does, else on the processor. */

export interface EngineOptions {
  /** The model's bytes (`network/figureModel.ts`); asked for when the first picture comes. */
  readonly loadModel: () => Promise<Uint8Array>;
  /** Makes the graphics card's kernels, `null` where there is none to use; `half` where memory may have been short. Tests give their own. */
  readonly onCard?: (model: FigureModel, options: { readonly half: boolean }) => Kernels | null;
  /** Optional helper worker factory for multi-core WebAssembly fallback when WebGL2 is unavailable. */
  readonly makeWasmWorker?: () => WasmHelperLike;
  /** Receives the underlying engine's `warm` handle so the cut worker can pre-load without changing `FigureFinder`. */
  readonly onEngine?: (engine: Pick<FigureEngine, 'warm'>) => void;
}

/** How often a card may be lost (sleep, a driver's reset, too little memory) before the processor takes over. */
const MOST_LOSSES = 2;

interface LoadedModel {
  readonly bytes: Uint8Array;
  readonly model: FigureModel;
}

export class FigureEngine {
  private loaded: Promise<LoadedModel> | null = null;
  private card: Kernels | null = null;
  private pool: Promise<WasmPool | null> | null = null;
  private readonly cardOf = new WeakMap<MaskDecoder, Kernels>();
  private losses = 0;
  /** There is no card, or it does not do this work. */
  private refused = false;
  private ended = false;

  constructor(private readonly options: EngineOptions) {
    options.onEngine?.(this);
  }

  /** Pre-loads the model and initializes the graphics context (compiling shaders in parallel) without running inference. */
  async warm(): Promise<void> {
    if (this.ended) return;
    const { bytes, model } = await this.load();
    if (this.ended) return;
    if (!this.refused && this.losses < MOST_LOSSES) {
      this.card ??= (this.options.onCard ?? createGlKernels)(model, { half: this.losses > 0 || constrainedDevice() });
      if (this.card) {
        this.card.warmWeights?.();
        return;
      }
      this.refused = true;
    }
    await this.wasmPool(bytes);
  }

  /** Encodes the network's picture (`FigureView.pixels`) and answers of it from then on. */
  async decoderFor(pixels: Float32Array): Promise<MaskDecoder> {
    if (this.ended) throw new Error('The figure finder was closed.');
    const { bytes, model } = await this.load();
    while (!this.refused && this.losses < MOST_LOSSES) {
      this.card ??= (this.options.onCard ?? createGlKernels)(model, { half: this.losses > 0 || constrainedDevice() });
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
    const pool = await this.wasmPool(bytes);
    if (pool) {
      try {
        return await onProcessor(model, pixels, pool);
      } catch {
        // A helper worker crashed or ran out of memory: drop the pool and retry single-threaded.
        pool.dispose();
        this.pool = Promise.resolve(null);
      }
    }
    return onProcessor(model, pixels, null);
  }

  /** `decoder` failed. Says whether another may do better: what a card holds can vanish, what the processor holds cannot. */
  gaveUpOn(decoder: MaskDecoder, error: unknown): boolean {
    const card = this.cardOf.get(decoder);
    if (card) this.failed(card, error);
    return card !== undefined;
  }

  private load(): Promise<LoadedModel> {
    this.loaded ??= this.options.loadModel().then((bytes) => ({ bytes, model: openFigureModel(bytes) })).catch((error: unknown) => {
      this.loaded = null;
      throw error;
    });
    return this.loaded;
  }

  private wasmPool(bytes: Uint8Array): Promise<WasmPool | null> {
    if (!this.options.makeWasmWorker || this.ended) return Promise.resolve(null);
    this.pool ??= WasmPool.create(bytes, this.options.makeWasmWorker);
    return this.pool;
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

  dispose(): void {
    this.ended = true;
    this.card?.dispose();
    this.card = null;
    void this.pool?.then((pool) => pool?.dispose());
    this.pool = null;
    this.loaded = null;
  }
}

/** Encoding takes ten times the memory of answering, and a WebAssembly memory never shrinks: a second one answers. */
async function onProcessor(model: FigureModel, pixels: Float32Array, pool: WasmPool | null): Promise<MaskDecoder> {
  const large = await createWasmKernels(model, pool, 6144);
  let small: Kernels | null = null;
  try {
    const { embedding, early } = await encodeImage(large, pixels);
    small = await createWasmKernels(model, pool, 3072);
    const moved = async (x: Tensor): Promise<Tensor> => small!.input(await large.read(x), x.width, x.height, x.channels);
    const features: ImageFeatures = { embedding: await moved(embedding), early: await moved(early) };
    return createMaskDecoder(small, model, features);
  } catch (error: unknown) {
    small?.dispose();
    throw error;
  } finally {
    large.dispose();
  }
}
