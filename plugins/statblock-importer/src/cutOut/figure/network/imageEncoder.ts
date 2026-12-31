import type { Bend, Kernels, Tensor, Windows } from './kernels';

/**
 * TinyViT, the image half of MobileSAM (Zhang et al. 2023): a square picture of `INPUT_SIZE` pixels becomes a grid of
 * `GRID` × `GRID` pixels that say what lies where. Slow, and needed once for a picture: every square, point and mark is
 * answered from its result (`maskDecoder.ts`).
 */

export const INPUT_SIZE = 1024;
export const GRID = INPUT_SIZE / 16;

/** Blocks, heads and window of the three stages that attend. */
const STAGES = [
  { blocks: 2, heads: 4, window: 7 },
  { blocks: 6, heads: 5, window: 14 },
  { blocks: 2, heads: 10, window: 7 },
] as const;

export interface ImageFeatures {
  readonly embedding: Tensor;
  /** The features of the first attending stage, where fine shapes still show, through the first layer of what refines a mask. */
  readonly early: Tensor;
}

const project = (k: Kernels, x: Tensor, layer: string, bend?: Bend): Promise<Tensor> => (k.projectAsync ? k.projectAsync(x, layer, bend) : Promise.resolve(k.project(x, layer, bend)));
const convolve = (k: Kernels, x: Tensor, layer: string, step: 1 | 2, bend?: Bend): Promise<Tensor> => (k.convolveAsync ? k.convolveAsync(x, layer, step, bend) : Promise.resolve(k.convolve(x, layer, step, bend)));
const filter = (k: Kernels, x: Tensor, layer: string, step: 1 | 2, bend?: Bend): Promise<Tensor> => (k.filterAsync ? k.filterAsync(x, layer, step, bend) : Promise.resolve(k.filter(x, layer, step, bend)));
const attendWin = (k: Kernels, x: Tensor, windows: Windows): Promise<Tensor> => (k.attendInWindowsAsync ? k.attendInWindowsAsync(x, windows) : Promise.resolve(k.attendInWindows(x, windows)));

/** The result of `step`, with its input freed. */
async function replacing(kernels: Kernels, x: Tensor, step: (x: Tensor) => Promise<Tensor> | Tensor): Promise<Tensor> {
  const next = await step(x);
  kernels.free(x);
  return next;
}

async function convolutionBlock(kernels: Kernels, x: Tensor, name: string): Promise<Tensor> {
  let inner = await project(kernels, x, `${name}.conv1`, 'gelu');
  inner = await replacing(kernels, inner, (y) => filter(kernels, y, `${name}.conv2`, 1, 'gelu'));
  inner = await replacing(kernels, inner, (y) => project(kernels, y, `${name}.conv3`));
  const joined = kernels.sum(x, inner, 'gelu');
  kernels.free(x, inner);
  return joined;
}

/** From one stage to the next: other channels and, but for the last, half the width and height. */
async function merge(kernels: Kernels, x: Tensor, name: string, step: 1 | 2): Promise<Tensor> {
  let next = await replacing(kernels, x, (y) => project(kernels, y, `${name}.conv1`, 'gelu'));
  next = await replacing(kernels, next, (y) => filter(kernels, y, `${name}.conv2`, step, 'gelu'));
  return replacing(kernels, next, (y) => project(kernels, y, `${name}.conv3`));
}

async function attendingBlock(kernels: Kernels, x: Tensor, name: string, heads: number, size: number): Promise<Tensor> {
  const { width, height } = x;
  const whole = (length: number): number => Math.ceil(length / size) * size;
  let inner = kernels.normalise(x, `${name}.attn.norm`, 'none', { width: whole(width), height: whole(height) });
  inner = await replacing(kernels, inner, (y) => project(kernels, y, `${name}.attn.qkv`));
  inner = await replacing(kernels, inner, (y) => attendWin(kernels, y, { heads, size, width, height, bias: `${name}.attn.attention_biases` }));
  inner = await replacing(kernels, inner, (y) => project(kernels, y, `${name}.attn.proj`));
  let next = kernels.sum(x, inner);
  kernels.free(x, inner);
  next = await replacing(kernels, next, (y) => filter(kernels, y, `${name}.local_conv`, 1));
  inner = kernels.normalise(next, `${name}.mlp.norm`);
  inner = await replacing(kernels, inner, (y) => project(kernels, y, `${name}.mlp.fc1`, 'gelu'));
  inner = await replacing(kernels, inner, (y) => project(kernels, y, `${name}.mlp.fc2`));
  const joined = kernels.sum(next, inner);
  kernels.free(next, inner);
  return joined;
}

/** `pixels`: red, green, blue and a zero for each, as `figureView.ts` brings them to the network's range. */
export async function encodeImage(kernels: Kernels, pixels: Float32Array): Promise<ImageFeatures> {
  let x = await replacing(kernels, kernels.input(pixels, INPUT_SIZE, INPUT_SIZE, 4), (y) => convolve(kernels, y, 'patch_embed.seq.0', 2, 'gelu'));
  x = await replacing(kernels, x, (y) => convolve(kernels, y, 'patch_embed.seq.2', 2));
  for (const block of [0, 1]) {
    x = await convolutionBlock(kernels, x, `layers.0.blocks.${block}`);
    await kernels.pause();
  }
  x = await merge(kernels, x, 'layers.0.downsample', 2);
  let early: Tensor | null = null;
  for (const [index, stage] of STAGES.entries()) {
    const name = `layers.${index + 1}`;
    for (let block = 0; block < stage.blocks; block++) {
      x = await attendingBlock(kernels, x, `${name}.blocks.${block}`, stage.heads, stage.window);
      await kernels.pause();
    }
    if (index === STAGES.length - 1) break;
    // The second merge keeps the size: the grid of the last stage is the grid of the answer.
    x = await merge(kernels, x, `${name}.downsample`, index === 0 ? 2 : 1);
    if (index === 0) early = await project(kernels, x, 'compress_vit_feat.0');
  }
  x = await replacing(kernels, x, (y) => project(kernels, y, 'neck.0'));
  x = await replacing(kernels, x, (y) => kernels.normalise(y, 'neck.1'));
  x = await replacing(kernels, x, (y) => convolve(kernels, y, 'neck.2', 1));
  x = await replacing(kernels, x, (y) => kernels.normalise(y, 'neck.3'));
  if (!early) throw new Error('The network has no early features.');
  return { embedding: x, early };
}
