import type { RenderedImage } from '../../source/pdfTypes';
import type { EdgeScratch, ForegroundLevelScratch, PreparedEdgePicture, RgbPyramidLevel } from './edgeTypes';

// WeakMap lets the plain `settleEdges` entrypoint reuse prepared state across brush strokes on the
// same `bare` without leaking memory once the caller drops the image.
const preparedByRgba = new WeakMap<Uint8ClampedArray, PreparedEdgePicture>();

function buildHalfLevel(rgba: Uint8ClampedArray, width: number, height: number): RgbPyramidLevel {
  const w1 = (width + 1) >> 1;
  const h1 = (height + 1) >> 1;
  const n1 = w1 * h1;
  const r = new Float32Array(n1);
  const g = new Float32Array(n1);
  const b = new Float32Array(n1);

  for (let y = 0; y < h1; y++) {
    const sy0 = y << 1;
    const sy1 = sy0 + 1 < height ? sy0 + 1 : sy0;
    const row0 = sy0 * width;
    const row1 = sy1 * width;
    const drow = y * w1;
    for (let x = 0; x < w1; x++) {
      const sx0 = x << 1;
      const sx1 = sx0 + 1 < width ? sx0 + 1 : sx0;
      const p00 = (row0 + sx0) << 2;
      const p01 = (row0 + sx1) << 2;
      const p10 = (row1 + sx0) << 2;
      const p11 = (row1 + sx1) << 2;
      const di = drow + x;
      r[di] = 0.25 * (rgba[p00]! + rgba[p01]! + rgba[p10]! + rgba[p11]!);
      g[di] = 0.25 * (rgba[p00 + 1]! + rgba[p01 + 1]! + rgba[p10 + 1]! + rgba[p11 + 1]!);
      b[di] = 0.25 * (rgba[p00 + 2]! + rgba[p01 + 2]! + rgba[p10 + 2]! + rgba[p11 + 2]!);
    }
  }
  return { width: w1, height: h1, r, g, b };
}

function downsampleLevel(prev: RgbPyramidLevel): RgbPyramidLevel {
  const pw = prev.width;
  const ph = prev.height;
  const nw = (pw + 1) >> 1;
  const nh = (ph + 1) >> 1;
  const nn = nw * nh;
  const r = new Float32Array(nn);
  const g = new Float32Array(nn);
  const b = new Float32Array(nn);
  const pr = prev.r;
  const pg = prev.g;
  const pb = prev.b;

  for (let y = 0; y < nh; y++) {
    const y0 = y << 1;
    const y1 = y0 + 1 < ph ? y0 + 1 : y0;
    const r0 = y0 * pw;
    const r1 = y1 * pw;
    const dr = y * nw;
    for (let x = 0; x < nw; x++) {
      const x0 = x << 1;
      const x1 = x0 + 1 < pw ? x0 + 1 : x0;
      const i00 = r0 + x0;
      const i01 = r0 + x1;
      const i10 = r1 + x0;
      const i11 = r1 + x1;
      const di = dr + x;
      r[di] = 0.25 * (pr[i00]! + pr[i01]! + pr[i10]! + pr[i11]!);
      g[di] = 0.25 * (pg[i00]! + pg[i01]! + pg[i10]! + pg[i11]!);
      b[di] = 0.25 * (pb[i00]! + pb[i01]! + pb[i10]! + pb[i11]!);
    }
  }
  return { width: nw, height: nh, r, g, b };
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
    halfQ: new Int32Array(hn),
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
    pyramid.push(buildHalfLevel(rgba, width, height));
    while (pyramid[pyramid.length - 1]!.width > 16 && pyramid[pyramid.length - 1]!.height > 16) {
      pyramid.push(downsampleLevel(pyramid[pyramid.length - 1]!));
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
