/**
 * The operations the network is made of, each done by the graphics card (`webgl/`) or by the
 * processor (`wasm/`). The network itself (`imageEncoder.ts`, `maskDecoder.ts`) is written once, over these.
 */

/** A picture of numbers: `channels` for every pixel, always a multiple of four. Rows of vectors are pictures one pixel high. */
export interface Tensor {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
}

export type Bend = 'none' | 'gelu' | 'relu';

/** Attention among the pixels of each square window; the last ones reach past the picture, where `normalise` left its bias. */
export interface Windows {
  readonly heads: number;
  readonly size: number;
  /** The picture's own size, without what fills up the last windows. */
  readonly width: number;
  readonly height: number;
  /** Names what is added to a score for each head and distance. */
  readonly bias: string;
}

/** One vector of a row of them. */
export interface Look {
  readonly vectors: Tensor;
  readonly row: number;
}

/** Layers go by the names of the model's file (`FigureModel`). A result belongs to the caller until it is freed. */
export interface Kernels {
  readonly kind: 'webgl2' | 'wasm';
  /** Pixels row by row, the channels of each together. */
  input(numbers: Float32Array, width: number, height: number, channels: number): Tensor;
  /** The same weights for every pixel, from all its channels. */
  project(x: Tensor, layer: string, bend?: Bend): Tensor;
  /** A 3×3 filter from all channels to each. */
  convolve(x: Tensor, layer: string, step: 1 | 2, bend?: Bend): Tensor;
  /** A 3×3 filter for each channel by itself. */
  filter(x: Tensor, layer: string, step: 1 | 2, bend?: Bend): Tensor;
  /** Each pixel's channels brought to mean 0 and variance 1, then scaled; `filled` widens the picture with zeros first. */
  normalise(x: Tensor, layer: string, bend?: Bend, filled?: { readonly width: number; readonly height: number }): Tensor;
  sum(a: Tensor, b: Tensor, bend?: Bend): Tensor;
  /** `x` holds, for each head in turn, 32 channels of queries, of keys and of values. */
  attendInWindows(x: Tensor, windows: Windows): Tensor;
  /** Every pixel of `queries` attends to all of `keys`. */
  attend(queries: Tensor, keys: Tensor, values: Tensor, heads: number): Tensor;
  /** Twice as wide and high with a quarter of the channels: the four pixels lie after each other in the channels. */
  unfold(x: Tensor, bend?: Bend): Tensor;
  /** For each pixel its product with each of up to four vectors; four channels in any case. */
  match(x: Tensor, looks: readonly Look[]): Tensor;
  /** Optional multi-worker parallel variants for CPU-only execution. */
  projectAsync?(x: Tensor, layer: string, bend?: Bend): Promise<Tensor>;
  convolveAsync?(x: Tensor, layer: string, step: 1 | 2, bend?: Bend): Promise<Tensor>;
  filterAsync?(x: Tensor, layer: string, step: 1 | 2, bend?: Bend): Promise<Tensor>;
  attendInWindowsAsync?(x: Tensor, windows: Windows): Promise<Tensor>;
  read(x: Tensor): Promise<Float32Array>;
  free(...tensors: readonly Tensor[]): void;
  /** Lets other work of this thread have a turn, where the kernels run in it. */
  pause(): Promise<void>;
  /** Optional pre-upload of static weight textures during warm-up. */
  warmWeights?(): void;
  /** Gives back the memory of numbers nobody holds, where it can. */
  rest(): void;
  dispose(): void;
}

/** The graphics card was taken away (sleep, a driver's reset, too little memory). */
export class ContextLost extends Error {
  constructor() {
    super('The graphics context was lost.');
    this.name = 'ContextLost';
  }
}
