import { converse } from './conversation';
import type { FigureModel } from './figureModel';
import { FINE_MASK, FIRST_MASK, foldedMask, hintVectors, type Hints } from './hints';
import { GRID, type ImageFeatures } from './imageEncoder';
import type { Kernels, Tensor } from './kernels';
import { gridPositions, placeInWaves, VECTOR } from './positions';

/**
 * The mask half of MobileSAM with the finer mask of HQ-SAM (Ke et al. 2023): from the encoded picture and hints to masks
 * of the figure meant. Fast: it runs again for every mark.
 */

/** Hints that leave doubt are read three ways: a part, a larger part, the whole. */
export const READINGS = 3;

/** Masks as logits, `MASK_SIZE` squared. */
export interface Answer {
  /** For hints that leave no doubt. */
  readonly sure: Float32Array;
  readonly readings: readonly Reading[];
  /** The finer mask of what the hints most likely mean. */
  readonly fine: Float32Array;
}

export interface Reading {
  readonly logits: Float32Array;
  /** The network's own guess of how well the mask fits, 0 to 1. */
  readonly quality: number;
}

export interface MaskDecoder {
  answer(hints: Hints): Promise<Answer>;
  free(): void;
}

/** One number of every four. */
function everyFourth(numbers: Float32Array, from: number): Float32Array {
  const picked = new Float32Array(numbers.length / 4);
  for (let i = 0; i < picked.length; i++) picked[i] = numbers[i * 4 + from] ?? 0;
  return picked;
}

/** Static decoder tensors (`positions`, `noMask`) depend only on the model; reuse them across images on the same kernels. */
interface SharedDecoder {
  readonly positions: Tensor;
  readonly noMask: Tensor;
}
const sharedByKernels = new WeakMap<Kernels, WeakMap<FigureModel, SharedDecoder>>();

function sharedFor(kernels: Kernels, model: FigureModel): SharedDecoder {
  let byModel = sharedByKernels.get(kernels);
  if (!byModel) {
    byModel = new WeakMap();
    sharedByKernels.set(kernels, byModel);
  }
  const existing = byModel.get(model);
  if (existing) return existing;
  const positions = kernels.input(gridPositions(placeInWaves(model)), GRID, GRID, VECTOR);
  const nothing = kernels.input(new Float32Array(GRID * GRID * 4), GRID, GRID, 4);
  const noMask = kernels.project(nothing, 'mask.none');
  kernels.free(nothing);
  const made = { positions, noMask };
  byModel.set(model, made);
  return made;
}

/** Takes the encoded picture over: `free` frees it. */
export function createMaskDecoder(kernels: Kernels, model: FigureModel, image: ImageFeatures): MaskDecoder {
  const vectorsOf = hintVectors(model);
  const foldMask = foldedMask(model);
  const { positions, noMask } = sharedFor(kernels, model);
  const detail = fineDetail(kernels, image);

  /** The picture with the mask found so far drawn into it. */
  const pictureWith = (mask: Float32Array | null): Tensor => {
    if (!mask) return kernels.sum(image.embedding, noMask);
    const folded = kernels.input(foldMask(mask), GRID, GRID, 16);
    const first = kernels.project(folded, 'mask.3');
    const second = kernels.normalise(first, 'mask.4', 'gelu');
    const third = kernels.project(second, 'mask.6');
    const drawn = kernels.sum(image.embedding, third);
    kernels.free(folded, first, second, third);
    return drawn;
  };
  const threeLayers = (x: Tensor, name: string): Tensor => {
    const first = kernels.project(x, `${name}.layers.0`, 'relu');
    const second = kernels.project(first, `${name}.layers.1`, 'relu');
    const third = kernels.project(second, `${name}.layers.2`);
    kernels.free(first, second);
    return third;
  };
  /** The features the fine mask is read from. */
  const refined = async (features: Tensor): Promise<Tensor> => {
    const conv = (x: Tensor, layer: string): Promise<Tensor> => (kernels.convolveAsync ? kernels.convolveAsync(x, layer, 1) : Promise.resolve(kernels.convolve(x, layer, 1)));
    const wide = await conv(features, 'embedding_maskfeature.0');
    const even = kernels.normalise(wide, 'embedding_maskfeature.1', 'gelu');
    const own = await conv(even, 'embedding_maskfeature.3');
    const both = kernels.sum(own, detail);
    kernels.free(wide, even, own);
    return both;
  };

  return {
    async answer(hints): Promise<Answer> {
      const numbers = vectorsOf(hints);
      const asked = kernels.input(numbers, numbers.length / VECTOR, 1, VECTOR);
      const { vectors, pixels } = await converse(kernels, asked, pictureWith(hints.mask), positions);
      const proj = (x: Tensor, layer: string): Promise<Tensor> => (kernels.projectAsync ? kernels.projectAsync(x, layer) : Promise.resolve(kernels.project(x, layer)));
      const features = await enlargedAsync(kernels, await proj(pixels, 'output_upscaling.0'), 'output_upscaling', 'gelu');
      const fineFeatures = await refined(features);
      const looks = Array.from({ length: READINGS + 1 }, (_, index) => threeLayers(vectors, `output_hypernetworks_mlps.${index}`));
      const fineLook = threeLayers(vectors, 'hf_mlp');
      const judged = threeLayers(vectors, 'iou_prediction_head');
      const masks = kernels.match(features, looks.map((look, index) => ({ vectors: look, row: FIRST_MASK + index })));
      const fineMask = kernels.match(fineFeatures, [{ vectors: fineLook, row: FINE_MASK }]);
      const [plain, fine, qualities] = await Promise.all([kernels.read(masks), kernels.read(fineMask), kernels.read(judged)]);
      kernels.free(asked, vectors, pixels, features, fineFeatures, ...looks, fineLook, judged, masks, fineMask);
      return {
        sure: everyFourth(plain, 0),
        readings: Array.from({ length: READINGS }, (_, index) => ({ logits: everyFourth(plain, index + 1), quality: qualities[index + 1] ?? 0 })),
        fine: everyFourth(fine, 0),
      };
    },
    free: (): void => kernels.free(detail, image.embedding),
  };
}

/** Async version of `enlarged` that uses `projectAsync` when a multi-worker WASM pool is present. */
async function enlargedAsync(kernels: Kernels, x: Tensor, name: string, last: 'none' | 'gelu'): Promise<Tensor> {
  const wider = kernels.unfold(x);
  const even = kernels.normalise(wider, `${name}.1`, 'gelu');
  const second = kernels.projectAsync ? await kernels.projectAsync(even, `${name}.3`) : kernels.project(even, `${name}.3`);
  const widest = kernels.unfold(second, last);
  kernels.free(x, wider, even, second);
  return widest;
}

/** From the grid's size to the masks', four times as wide and high; `x` has gone through the first layer, and is freed. */
function enlarged(kernels: Kernels, x: Tensor, name: string, last: 'none' | 'gelu'): Tensor {
  const wider = kernels.unfold(x);
  const even = kernels.normalise(wider, `${name}.1`, 'gelu');
  const second = kernels.project(even, `${name}.3`);
  const widest = kernels.unfold(second, last);
  kernels.free(x, wider, even, second);
  return widest;
}

/** What HQ-SAM adds of the picture itself: the finished features and the early ones, both at the masks' size. */
function fineDetail(kernels: Kernels, image: ImageFeatures): Tensor {
  const late = enlarged(kernels, kernels.project(image.embedding, 'embedding_encoder.0'), 'embedding_encoder', 'none');
  const early = enlarged(kernels, image.early, 'compress_vit_feat', 'none');
  const both = kernels.sum(late, early);
  kernels.free(late, early);
  return both;
}
