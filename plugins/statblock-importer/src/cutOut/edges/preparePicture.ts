import type { RenderedImage } from '../../source/pdfTypes';

export interface RgbPyramidLevel {
  readonly width: number;
  readonly height: number;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
}

interface ForegroundLevelScratch {
  readonly a: Float32Array;
  readonly fr: Float32Array;
  readonly fg: Float32Array;
  readonly fb: Float32Array;
  readonly br: Float32Array;
  readonly bg: Float32Array;
  readonly bb: Float32Array;
}

export interface PreparedEdgePicture extends RenderedImage {
  readonly pyramid: readonly RgbPyramidLevel[];
  readonly fgScratch: readonly ForegroundLevelScratch[];
  readonly cleanP: Uint8Array;
  readonly alpha: Float32Array;
  readonly unknownIdx: Int32Array;
}

// The same picture is used for successive brush strokes. Dropping it releases all the buffers.
const preparedByRgba = new WeakMap<Uint8ClampedArray, PreparedEdgePicture>();

// Replicate the last sample on odd dimensions so every level stays aligned to the same pixel centres.
export function halve(
  src: Uint8ClampedArray | Float32Array, width: number, height: number,
  dst: Float32Array, stride = 1, channel = 0,
): void {
  let i = 0;
  for (let y = 0; y < height; y += 2) {
    const next = y + 1 < height ? width * stride : 0;
    for (let x = 0; x < width; x += 2) {
      const left = (y * width + x) * stride + channel;
      const right = x + 1 < width ? left + stride : left;
      dst[i++] = 0.25 * (src[left]! + src[right]! + src[left + next]! + src[right + next]!);
    }
  }
}

function halveRgb(rgba: Uint8ClampedArray, width: number, height: number, r: Float32Array, g: Float32Array, b: Float32Array): void {
  const rowStride = width * 4;
  let i = 0;
  for (let y = 0; y < height; y += 2) {
    const next = y + 1 < height ? rowStride : 0;
    const row = y * rowStride;
    for (let x = 0; x < width; x += 2) {
      const left = row + x * 4;
      const right = x + 1 < width ? left + 4 : left;
      const bl = left + next;
      const br = right + next;
      r[i] = 0.25 * (rgba[left]! + rgba[right]! + rgba[bl]! + rgba[br]!);
      g[i] = 0.25 * (rgba[left + 1]! + rgba[right + 1]! + rgba[bl + 1]! + rgba[br + 1]!);
      b[i] = 0.25 * (rgba[left + 2]! + rgba[right + 2]! + rgba[bl + 2]! + rgba[br + 2]!);
      i++;
    }
  }
}

function halfLevel(source: RenderedImage | RgbPyramidLevel): RgbPyramidLevel {
  const { width, height } = source;
  const w = (width + 1) >> 1;
  const h = (height + 1) >> 1;
  const r = new Float32Array(w * h);
  const g = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  if ('rgba' in source) {
    halveRgb(source.rgba, width, height, r, g, b);
  } else {
    halve(source.r, width, height, r);
    halve(source.g, width, height, g);
    halve(source.b, width, height, b);
  }
  return { width: w, height: h, r, g, b };
}

export function prepareEdgePicture(bare: RenderedImage): PreparedEdgePicture {
  const { width, height, rgba } = bare;
  const cached = preparedByRgba.get(rgba);
  if (cached && cached.width === width && cached.height === height) return cached;

  const pyramid = [halfLevel(bare)];
  let level = pyramid[0]!;
  while (level.width > 16 && level.height > 16) {
    level = halfLevel(level);
    pyramid.push(level);
  }
  const fgScratch: ForegroundLevelScratch[] = pyramid.map((lv) => {
    const len = lv.width * lv.height;
    return {
      a: new Float32Array(len),
      fr: new Float32Array(len),
      fg: new Float32Array(len),
      fb: new Float32Array(len),
      br: new Float32Array(len),
      bg: new Float32Array(len),
      bb: new Float32Array(len),
    };
  });
  const n = width * height;
  const prepared = {
    width, height, rgba, pyramid, fgScratch,
    cleanP: new Uint8Array(n),
    alpha: new Float32Array(n),
    unknownIdx: new Int32Array(n),
  };
  preparedByRgba.set(rgba, prepared);
  return prepared;
}
