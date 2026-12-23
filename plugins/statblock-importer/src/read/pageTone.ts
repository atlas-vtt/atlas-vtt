import type { Rect } from '../geometry/rect';
import { ART_DIM_LUT, artRegions, preserveArtRegions, type PaperStats, type TonePageSize } from './pageToneArt';
import { preservePaintedMasses } from './pageTonePaint';
import type { PageTone } from './readerTypes';

export { artRegions };

/**
 * Pure pixel-level reading tone transforms for PDF pages: warm parchment Sepia and art-preserving Dark mode.
 *
 * Dark mode performs hue-and-chroma-preserving perceptual lightness inversion for text, paper and headings, skips
 * inverting already-dark or full-bleed artwork pages, and delegates illustration preservation to `pageToneArt.ts`.
 */

/** Dark charcoal paper target (~#1d1d1d) and soft off-white ink target (~#e4e4e4), yielding ~13.3:1 contrast. */
const DARK_LO = 29 / 255;
const DARK_HI = 228 / 255;
const DARK_SPAN = DARK_HI - DARK_LO;
const SAMPLE_GRID = 32;
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

const SEPIA_R = new Uint8Array(256);
const SEPIA_G = new Uint8Array(256);
const SEPIA_B = new Uint8Array(256);
const DARK_GRAY = new Uint8Array(256);
const DARK_GRAY_32 = new Int32Array(256);
const NORM_255 = new Float64Array(256);

for (let i = 0; i < 256; i++) {
  SEPIA_R[i] = Math.min(255, Math.round(22 + i * 0.875));
  SEPIA_G[i] = Math.min(255, Math.round(20 + i * 0.848));
  SEPIA_B[i] = Math.min(255, Math.round(16 + i * 0.785));
  const v = Math.round((DARK_LO + (1 - i / 255) * DARK_SPAN) * 255);
  DARK_GRAY[i] = v;
  DARK_GRAY_32[i] = (0xff << 24) | (v << 16) | (v << 8) | v;
  NORM_255[i] = i / 255;
}

function aligned32(src: Uint8ClampedArray, out: Uint8ClampedArray): boolean {
  return LITTLE_ENDIAN && (src.byteOffset & 3) === 0 && (out.byteOffset & 3) === 0 && (src.length & 3) === 0;
}

/** Warm parchment reading tint: lowers glare, keeps text high-contrast (~15.6:1) and artwork natural. */
export function applySepiaTone(src: Uint8ClampedArray, out: Uint8ClampedArray): void {
  if (aligned32(src, out)) {
    const src32 = new Int32Array(src.buffer, src.byteOffset, src.length >>> 2);
    const out32 = new Int32Array(out.buffer, out.byteOffset, out.length >>> 2);
    let prevIn = 0;
    let prevOut = (SEPIA_B[0]! << 16) | (SEPIA_G[0]! << 8) | SEPIA_R[0]!;
    for (let i = 0; i < src32.length; i++) {
      const px = src32[i]!;
      if (px === prevIn) {
        out32[i] = prevOut;
        continue;
      }
      prevIn = px;
      prevOut = (px & ~0x00ffffff) | (SEPIA_B[(px >>> 16) & 0xff]! << 16) | (SEPIA_G[(px >>> 8) & 0xff]! << 8) | SEPIA_R[px & 0xff]!;
      out32[i] = prevOut;
    }
    return;
  }
  for (let i = 0; i < src.length; i += 4) {
    out[i] = SEPIA_R[src[i]!]!;
    out[i + 1] = SEPIA_G[src[i + 1]!]!;
    out[i + 2] = SEPIA_B[src[i + 2]!]!;
    out[i + 3] = src[i + 3]!;
  }
}

/** Channel distance over which the paper's grain spreads about its commonest colour. */
const PAPER_GRAIN = 24;

/** The paper's colour among a page's pale samples (`pale`: r, g, b in turn): the commonest one, not drawn off by pale art. */
function paperOf(pale: readonly number[]): PaperStats {
  const bins = new Map<number, number>();
  let common = 0xfff;
  let most = 0;
  for (let i = 0; i < pale.length; i += 3) {
    const bin = ((pale[i]! >> 4) << 8) | ((pale[i + 1]! >> 4) << 4) | (pale[i + 2]! >> 4);
    const count = (bins.get(bin) ?? 0) + 1;
    bins.set(bin, count);
    if (count > most) { most = count; common = bin; }
  }
  const [r, g, b] = [(common >> 8) * 16 + 8, ((common >> 4) & 15) * 16 + 8, (common & 15) * 16 + 8];
  let [n, sumR, sumG, sumB] = [0, 0, 0, 0];
  for (let i = 0; i < pale.length; i += 3) {
    if (Math.abs(pale[i]! - r) > PAPER_GRAIN || Math.abs(pale[i + 1]! - g) > PAPER_GRAIN || Math.abs(pale[i + 2]! - b) > PAPER_GRAIN) continue;
    n++;
    sumR += pale[i]!;
    sumG += pale[i + 1]!;
    sumB += pale[i + 2]!;
  }
  return n > 0 ? { paperR: sumR / n, paperG: sumG / n, paperB: sumB / n } : { paperR: 255, paperG: 255, paperB: 255 };
}

interface PageStats extends PaperStats {
  readonly fullPageArt: boolean;
}

function samplePageStats(src: Uint8ClampedArray, width: number, height: number): PageStats {
  let lumSum = 0;
  let bright = 0;
  let colorful = 0;
  let samples = 0;
  const pale: number[] = [];
  const stepX = Math.max(1, Math.floor(width / SAMPLE_GRID));
  const stepY = Math.max(1, Math.floor(height / SAMPLE_GRID));
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const at = (y * width + x) * 4;
      const r = src[at]!;
      const g = src[at + 1]!;
      const b = src[at + 2]!;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      lumSum += lum;
      samples++;
      if (lum > 185) {
        bright++;
        pale.push(r, g, b);
      }
      if (chroma > 25) colorful++;
    }
  }
  const meanLum = lumSum / Math.max(1, samples);
  const brightShare = bright / Math.max(1, samples);
  const colorfulShare = colorful / Math.max(1, samples);
  const fullPageArt = brightShare < 0.35 && (meanLum < 130 || colorfulShare > 0.35);
  return { fullPageArt, ...paperOf(pale) };
}

function invertColorRgb(r: number, g: number, b: number): number {
  const rn = NORM_255[r]!;
  const gn = NORM_255[g]!;
  const bn = NORM_255[b]!;
  const max = rn > gn ? (rn > bn ? rn : bn) : (gn > bn ? gn : bn);
  const min = rn < gn ? (rn < bn ? rn : bn) : (gn < bn ? gn : bn);
  const y = 0.2126 * rn + 0.7152 * gn + 0.0722 * bn;
  const m = 0.55 * y + 0.45 * ((max + min) * 0.5);
  const m2 = DARK_LO + (1 - m) * DARK_SPAN;
  const dr = rn - m;
  const dg = gn - m;
  const db = bn - m;
  let k = 1;
  if (dr > 1e-6) k = Math.min(k, (1 - m2) / dr);
  else if (dr < -1e-6) k = Math.min(k, -m2 / dr);
  if (dg > 1e-6) k = Math.min(k, (1 - m2) / dg);
  else if (dg < -1e-6) k = Math.min(k, -m2 / dg);
  if (db > 1e-6) k = Math.min(k, (1 - m2) / db);
  else if (db < -1e-6) k = Math.min(k, -m2 / db);
  if (k < 0) k = 0;
  const or = ((m2 + dr * k) * 255 + 0.5) | 0;
  const og = ((m2 + dg * k) * 255 + 0.5) | 0;
  const ob = ((m2 + db * k) * 255 + 0.5) | 0;
  return (0xff << 24) | (ob << 16) | (og << 8) | or;
}

function invertPagePixels(src: Uint8ClampedArray, out: Uint8ClampedArray): void {
  if (aligned32(src, out)) {
    const src32 = new Int32Array(src.buffer, src.byteOffset, src.length >>> 2);
    const out32 = new Int32Array(out.buffer, out.byteOffset, out.length >>> 2);
    let prevRgb = -1;
    let prevOut = 0;
    for (let i = 0; i < src32.length; i++) {
      const rgb = src32[i]! & 0x00ffffff;
      if (rgb === prevRgb) {
        out32[i] = prevOut;
        continue;
      }
      prevRgb = rgb;
      const r = rgb & 0xff;
      const g = (rgb >>> 8) & 0xff;
      const b = (rgb >>> 16) & 0xff;
      prevOut = r === g && g === b ? DARK_GRAY_32[r]! : invertColorRgb(r, g, b);
      out32[i] = prevOut;
    }
    return;
  }
  let prevR = -1;
  let prevG = -1;
  let prevB = -1;
  let prevOut = 0;
  for (let i = 0; i < src.length; i += 4) {
    const r = src[i]!;
    const g = src[i + 1]!;
    const b = src[i + 2]!;
    if (r !== prevR || g !== prevG || b !== prevB) {
      prevR = r;
      prevG = g;
      prevB = b;
      prevOut = r === g && g === b ? DARK_GRAY_32[r]! : invertColorRgb(r, g, b);
    }
    out[i] = prevOut & 0xff;
    out[i + 1] = (prevOut >>> 8) & 0xff;
    out[i + 2] = (prevOut >>> 16) & 0xff;
    out[i + 3] = 255;
  }
}

/** Art-preserving dark reading tone for a rendered page bitmap. */
export function applyDarkTone(
  src: Uint8ClampedArray,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  pageSize: TonePageSize,
  regions: readonly Rect[],
): void {
  const stats = samplePageStats(src, width, height);
  if (stats.fullPageArt) {
    if (aligned32(src, out)) {
      const src32 = new Int32Array(src.buffer, src.byteOffset, src.length >>> 2);
      const out32 = new Int32Array(out.buffer, out.byteOffset, out.length >>> 2);
      for (let i = 0; i < src32.length; i++) {
        const px = src32[i]!;
        out32[i] = (0xff << 24) | (ART_DIM_LUT[(px >>> 16) & 0xff]! << 16) | (ART_DIM_LUT[(px >>> 8) & 0xff]! << 8) | ART_DIM_LUT[px & 0xff]!;
      }
      return;
    }
    for (let i = 0; i < src.length; i += 4) {
      out[i] = ART_DIM_LUT[src[i]!]!;
      out[i + 1] = ART_DIM_LUT[src[i + 1]!]!;
      out[i + 2] = ART_DIM_LUT[src[i + 2]!]!;
      out[i + 3] = 255;
    }
    return;
  }
  invertPagePixels(src, out);
  const [sx, sy] = [width / Math.max(1, pageSize.width), height / Math.max(1, pageSize.height)];
  const pictures = regions.map(([x0, y0, x1, y1]): Rect => [x0 * sx, y0 * sy, x1 * sx, y1 * sy]);
  preservePaintedMasses(src, out, width, height, sy, { r: stats.paperR, g: stats.paperG, b: stats.paperB }, ART_DIM_LUT, pictures);
  if (regions.length > 0) preserveArtRegions(src, out, width, height, pageSize, regions, stats);
}

/** Applies `tone` to RGBA pixels; returns `src` untouched when `tone === 'paper'`. */
export function applyPageTone(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  tone: PageTone,
  pageSize: TonePageSize = { width, height },
  regions: readonly Rect[] = [],
): Uint8ClampedArray {
  if (tone === 'paper') return src;
  const out = new Uint8ClampedArray(src.length);
  if (tone === 'sepia') applySepiaTone(src, out);
  else applyDarkTone(src, out, width, height, pageSize, regions);
  return out;
}
