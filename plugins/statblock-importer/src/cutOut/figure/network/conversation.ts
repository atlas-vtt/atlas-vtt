import type { Kernels, Tensor } from './kernels';

/**
 * The two-way transformer of the mask half: the vectors (what is asked) and the picture's pixels look at each other in
 * turn, so the vectors learn what they mean here and the pixels which of them they belong to.
 */

const HEADS = 8;
const LAYERS = 2;

export interface Talked {
  readonly vectors: Tensor;
  readonly pixels: Tensor;
}

/** `asked` stays the caller's; `picture` is freed. `positions` says where each pixel of the picture is. */
export function converse(kernels: Kernels, asked: Tensor, picture: Tensor, positions: Tensor): Talked {
  const attention = (name: string, queries: Tensor, keys: Tensor, values: Tensor): Tensor => {
    const parts = [kernels.project(queries, `${name}.q_proj`), kernels.project(keys, `${name}.k_proj`), kernels.project(values, `${name}.v_proj`)] as const;
    const seen = kernels.attend(...parts, HEADS);
    const result = kernels.project(seen, `${name}.out_proj`);
    kernels.free(...parts, seen);
    return result;
  };
  /** `x` with `change` added, normalised; frees both. */
  const joined = (x: Tensor, change: Tensor, norm: string): Tensor => {
    const both = kernels.sum(x, change);
    const next = kernels.normalise(both, norm);
    kernels.free(x, change, both);
    return next;
  };
  /** The vectors among themselves. The first layer as it was trained: without their own meaning added, and nothing kept. */
  const amongThemselves = (vectors: Tensor | null, name: string): Tensor => {
    if (!vectors) {
      const looked = attention(`${name}.self_attn`, asked, asked, asked);
      const next = kernels.normalise(looked, `${name}.norm1`);
      kernels.free(looked);
      return next;
    }
    const marked = kernels.sum(vectors, asked);
    const looked = attention(`${name}.self_attn`, marked, marked, vectors);
    kernels.free(marked);
    return joined(vectors, looked, `${name}.norm1`);
  };
  const atPicture = (vectors: Tensor, placed: Tensor, pixels: Tensor, attends: string, norm: string): Tensor => {
    const marked = kernels.sum(vectors, asked);
    const looked = attention(attends, marked, placed, pixels);
    kernels.free(marked);
    return joined(vectors, looked, norm);
  };

  let vectors: Tensor | null = null;
  let pixels = picture;
  for (let layer = 0; layer < LAYERS; layer++) {
    const name = `transformer.layers.${layer}`;
    const placed = kernels.sum(pixels, positions);
    vectors = atPicture(amongThemselves(vectors, name), placed, pixels, `${name}.cross_attn_token_to_image`, `${name}.norm2`);
    const wide = kernels.project(vectors, `${name}.mlp.lin1`, 'relu');
    vectors = joined(vectors, kernels.project(wide, `${name}.mlp.lin2`), `${name}.norm3`);
    const marked = kernels.sum(vectors, asked);
    pixels = joined(pixels, attention(`${name}.cross_attn_image_to_token`, placed, marked, vectors), `${name}.norm4`);
    kernels.free(wide, marked, placed);
  }
  if (!vectors) throw new Error('Nothing was asked.');
  const placed = kernels.sum(pixels, positions);
  vectors = atPicture(vectors, placed, pixels, 'transformer.final_attn_token_to_image', 'transformer.norm_final_attn');
  kernels.free(placed);
  return { vectors, pixels };
}
