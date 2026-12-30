import type { Kernels, Tensor } from './kernels';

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

/** The result of `step`, with its input freed. */
function replacing(kernels: Kernels, x: Tensor, step: (x: Tensor) => Tensor): Tensor {
  const next = step(x);
  kernels.free(x);
  return next;
}

function convolutionBlock(kernels: Kernels, x: Tensor, name: string): Tensor {
  let inner = kernels.project(x, `${name}.conv1`, 'gelu');
  inner = replacing(kernels, inner, (y) => kernels.filter(y, `${name}.conv2`, 1, 'gelu'));
  inner = replacing(kernels, inner, (y) => kernels.project(y, `${name}.conv3`));
  const joined = kernels.sum(x, inner, 'gelu');
  kernels.free(x, inner);
  return joined;
}

/** From one stage to the next: other channels and, but for the last, half the width and height. */
function merge(kernels: Kernels, x: Tensor, name: string, step: 1 | 2): Tensor {
  let next = replacing(kernels, x, (y) => kernels.project(y, `${name}.conv1`, 'gelu'));
  next = replacing(kernels, next, (y) => kernels.filter(y, `${name}.conv2`, step, 'gelu'));
  return replacing(kernels, next, (y) => kernels.project(y, `${name}.conv3`));
}

function attendingBlock(kernels: Kernels, x: Tensor, name: string, heads: number, size: number): Tensor {
  const { width, height } = x;
  const whole = (length: number): number => Math.ceil(length / size) * size;
  let inner = kernels.normalise(x, `${name}.attn.norm`, 'none', { width: whole(width), height: whole(height) });
  inner = replacing(kernels, inner, (y) => kernels.project(y, `${name}.attn.qkv`));
  inner = replacing(kernels, inner, (y) => kernels.attendInWindows(y, { heads, size, width, height, bias: `${name}.attn.attention_biases` }));
  inner = replacing(kernels, inner, (y) => kernels.project(y, `${name}.attn.proj`));
  let next = kernels.sum(x, inner);
  kernels.free(x, inner);
  next = replacing(kernels, next, (y) => kernels.filter(y, `${name}.local_conv`, 1));
  inner = kernels.normalise(next, `${name}.mlp.norm`);
  inner = replacing(kernels, inner, (y) => kernels.project(y, `${name}.mlp.fc1`, 'gelu'));
  inner = replacing(kernels, inner, (y) => kernels.project(y, `${name}.mlp.fc2`));
  const joined = kernels.sum(next, inner);
  kernels.free(next, inner);
  return joined;
}

/** `pixels`: red, green, blue and a zero for each, as `figureView.ts` brings them to the network's range. */
export async function encodeImage(kernels: Kernels, pixels: Float32Array): Promise<ImageFeatures> {
  let x = replacing(kernels, kernels.input(pixels, INPUT_SIZE, INPUT_SIZE, 4), (y) => kernels.convolve(y, 'patch_embed.seq.0', 2, 'gelu'));
  x = replacing(kernels, x, (y) => kernels.convolve(y, 'patch_embed.seq.2', 2));
  for (const block of [0, 1]) {
    x = convolutionBlock(kernels, x, `layers.0.blocks.${block}`);
    await kernels.pause();
  }
  x = merge(kernels, x, 'layers.0.downsample', 2);
  let early: Tensor | null = null;
  for (const [index, stage] of STAGES.entries()) {
    const name = `layers.${index + 1}`;
    for (let block = 0; block < stage.blocks; block++) {
      x = attendingBlock(kernels, x, `${name}.blocks.${block}`, stage.heads, stage.window);
      await kernels.pause();
    }
    if (index === STAGES.length - 1) break;
    // The second merge keeps the size: the grid of the last stage is the grid of the answer.
    x = merge(kernels, x, `${name}.downsample`, index === 0 ? 2 : 1);
    if (index === 0) early = kernels.project(x, 'compress_vit_feat.0');
  }
  x = replacing(kernels, x, (y) => kernels.project(y, 'neck.0'));
  x = replacing(kernels, x, (y) => kernels.normalise(y, 'neck.1'));
  x = replacing(kernels, x, (y) => kernels.convolve(y, 'neck.2', 1));
  x = replacing(kernels, x, (y) => kernels.normalise(y, 'neck.3'));
  if (!early) throw new Error('The network has no early features.');
  return { embedding: x, early };
}
