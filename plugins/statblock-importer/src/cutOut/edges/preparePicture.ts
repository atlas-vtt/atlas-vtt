import type { RenderedImage } from '../../source/pdfTypes';
import type { EdgeScratch, ForegroundLevelScratch, PreparedEdgePicture, RgbPyramidLevel } from './edgeTypes';

// WeakMap lets the plain `settleEdges` entrypoint reuse prepared state across brush strokes on the
// same `bare` without leaking memory once the caller drops the image.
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

function halfLevel(source: RenderedImage | RgbPyramidLevel): RgbPyramidLevel {
  const { width, height } = source;
  const w = (width + 1) >> 1;
  const h = (height + 1) >> 1;
  const r = new Float32Array(w * h);
  const g = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  if ('rgba' in source) {
    halve(source.rgba, width, height, r, 4, 0);
    halve(source.rgba, width, height, g, 4, 1);
    halve(source.rgba, width, height, b, 4, 2);
  } else {
    halve(source.r, width, height, r);
    halve(source.g, width, height, g);
    halve(source.b, width, height, b);
  }
  return { width: w, height: h, r, g, b };
}

function createScratch(width: number, height: number, halfWidth: number, halfHeight: number): EdgeScratch {
  const n = width * height;
  const hn = halfWidth * halfHeight;
  return {
    cleanP: new Uint8Array(n),
    bgDiff: new Uint8Array(n),
    alpha: new Float32Array(n),
    extBg: new Uint8Array(n),
    reachable: new Uint8Array(n),
    depth: new Uint16Array(n),
    bfsQ: new Int32Array(n),
    bgHalfR: new Float32Array(hn),
    bgHalfG: new Float32Array(hn),
    bgHalfB: new Float32Array(hn),
    distHalf: new Uint8Array(hn),
  };
}

/**
 * Prepares reusable half-resolution RGB pyramids and typed-array scratch for a `bare` image.
 * Call once per picture when interactively refining edges with brush strokes.
 */
export function prepareEdgePicture(bare: RenderedImage): PreparedEdgePicture {
  const { width, height, rgba } = bare;
  const cached = preparedByRgba.get(rgba);
  if (cached && cached.width === width && cached.height === height) return cached;

  const pyramid: RgbPyramidLevel[] = [];
  if (width > 0 && height > 0) {
    pyramid.push(halfLevel(bare));
    while (pyramid[pyramid.length - 1]!.width > 16 && pyramid[pyramid.length - 1]!.height > 16) {
      pyramid.push(halfLevel(pyramid[pyramid.length - 1]!));
    }
  }
  const half = pyramid[0];
  const scratch = createScratch(width, height, half?.width ?? 0, half?.height ?? 0);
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
  const prepared: PreparedEdgePicture = { width, height, rgba, pyramid, scratch, fgScratch };
  preparedByRgba.set(rgba, prepared);
  return prepared;
}
