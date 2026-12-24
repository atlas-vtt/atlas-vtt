import { rectArea, type Rect } from '../geometry/rect';
import type { ImageDraw } from '../source/pdfTypes';
import { BACKGROUND_SHARE, JOIN_PT } from './pagePictures';
import { markPockets } from './pageTonePockets';

/**
 * Non-background illustration detection and dark-mode artwork preservation: opaque framed illustrations keep their
 * original colours (gently dimmed to avoid glare), transparent vignettes strip their bright paper margin via a
 * border-seeded flood-fill matte so no bright rectangular halo appears, text printed on that paper inverts with it, and
 * B&W ink drawings invert with the page.
 */

export interface TonePageSize {
  readonly width: number;
  readonly height: number;
}

export interface PaperStats {
  readonly paperR: number;
  readonly paperG: number;
  readonly paperB: number;
}

/** Gentle glare softening applied to preserved artwork in dark mode so pure white highlights do not glare. */
export const ART_DIM = 0.94;
export const ART_DIM_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) ART_DIM_LUT[i] = (i * ART_DIM + 0.5) | 0;
const ART_MIN_SIDE_PT = 28;
const ART_MIN_SHARE = 0.004;
/** The tallest line of letters, in points, that a text panel laid over a painting's box holds. */
const INK_MAX_PT = 30;
/** Ink is near grey (mean channel spread below this), and enough of a letter is far from the paper: a thin "O" is
 * mostly the paper it encloses. */
const INK_MAX_CHROMA = 32;
const INK_PAPER_DIST = 70;
const INK_MIN_SHARE = 0.2;
/** Below this share of paper along its border a picture is framed; up to a vignette's share some of it is a painting's pale
 * edge, so only the bare paper there is taken off. */
const FRAMED_SHARE = 0.08;
const VIGNETTE_SHARE = 0.35;
const PAPER_LIMIT = 46;
const GRAIN_LIMIT = 30;

function meet(a: Rect, b: Rect): boolean {
  const gapX = Math.max(a[0], b[0]) - Math.min(a[2], b[2]);
  const gapY = Math.max(a[1], b[1]) - Math.min(a[3], b[3]);
  const edge = (gap: number): boolean => gap >= -JOIN_PT && gap <= JOIN_PT;
  return (edge(gapX) && gapY < -JOIN_PT) || (edge(gapY) && gapX < -JOIN_PT);
}

function union(a: Rect, b: Rect): Rect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Non-background raster illustration boxes on a page (in page points), joining contiguous strips/tiles. */
export function artRegions(draws: readonly ImageDraw[], size: TonePageSize): Rect[] {
  const page = Math.max(1, size.width * size.height);
  const isBackground = (rect: Rect): boolean => rectArea(rect) / page > BACKGROUND_SHARE;
  const boxes: Rect[] = [];
  for (const draw of draws) {
    if (draw.kind !== 'image' || !draw.visible || isBackground(draw.visible)) continue;
    boxes.push(draw.visible);
  }
  let groups = boxes;
  for (let changed = true; changed;) {
    changed = false;
    const next: Rect[] = [];
    for (const box of groups) {
      const idx = next.findIndex((other) => meet(other, box));
      if (idx < 0) next.push(box);
      else {
        next[idx] = union(next[idx]!, box);
        changed = true;
      }
    }
    groups = next;
  }
  return groups.filter((rect) => {
    if (isBackground(rect)) return false;
    const short = Math.min(rect[2] - rect[0], rect[3] - rect[1]);
    return short >= ART_MIN_SIDE_PT && rectArea(rect) / page >= ART_MIN_SHARE;
  });
}

function inkOnPaper(
  src: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  bw: number,
  bh: number,
  ext: Uint8Array,
  queue: Int32Array,
  inkPx: number,
  paperR: number,
  paperG: number,
  paperB: number,
): Uint8Array {
  const count = bw * bh;
  const ink = new Uint8Array(count);
  const seen = new Uint8Array(count);
  for (let start = 0; start < count; start++) {
    if (ext[start] || seen[start]) continue;
    let head = 0;
    let tail = 0;
    let top = bh;
    let bottom = 0;
    let chroma = 0;
    let inked = 0;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const cur = queue[head++]!;
      const ly = (cur / bw) | 0;
      const lx = cur - ly * bw;
      if (ly < top) top = ly;
      if (ly > bottom) bottom = ly;
      const at = ((y0 + ly) * width + (x0 + lx)) * 4;
      const r = src[at]!;
      const g = src[at + 1]!;
      const b = src[at + 2]!;
      const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
      chroma += maxC - minC;
      const dr = r > paperR ? r - paperR : paperR - r;
      const dg = g > paperG ? g - paperG : paperG - g;
      const db = b > paperB ? b - paperB : paperB - b;
      if (dr > INK_PAPER_DIST || dg > INK_PAPER_DIST || db > INK_PAPER_DIST) inked++;
      if (lx > 0 && !ext[cur - 1] && !seen[cur - 1]) { seen[cur - 1] = 1; queue[tail++] = cur - 1; }
      if (lx + 1 < bw && !ext[cur + 1] && !seen[cur + 1]) { seen[cur + 1] = 1; queue[tail++] = cur + 1; }
      if (ly > 0 && !ext[cur - bw] && !seen[cur - bw]) { seen[cur - bw] = 1; queue[tail++] = cur - bw; }
      if (ly + 1 < bh && !ext[cur + bw] && !seen[cur + bw]) { seen[cur + bw] = 1; queue[tail++] = cur + bw; }
    }
    if (bottom - top + 1 <= inkPx && chroma / tail < INK_MAX_CHROMA && inked / tail >= INK_MIN_SHARE) {
      for (let i = 0; i < tail; i++) ink[queue[i]!] = 1;
    }
  }
  return ink;
}

function preserveVignette(
  src: Uint8ClampedArray,
  out: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  bw: number,
  bh: number,
  inkPx: number,
  scale: number,
  limit: number,
  paperR: number,
  paperG: number,
  paperB: number,
): void {
  const count = bw * bh;
  const ext = new Uint8Array(count);
  const queue = new Int32Array(count);
  let head = 0;
  let tail = 0;
  const seed = (lx: number, ly: number): void => {
    const idx = ly * bw + lx;
    if (ext[idx]) return;
    const at = ((y0 + ly) * width + (x0 + lx)) * 4;
    const r = src[at]!;
    const g = src[at + 1]!;
    const b = src[at + 2]!;
    const dr = r > paperR ? r - paperR : paperR - r;
    const dg = g > paperG ? g - paperG : paperG - g;
    const db = b > paperB ? b - paperB : paperB - b;
    if (dr < limit && dg < limit && db < limit) {
      ext[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let lx = 0; lx < bw; lx++) {
    seed(lx, 0);
    seed(lx, bh - 1);
  }
  for (let ly = 1; ly < bh - 1; ly++) {
    seed(0, ly);
    seed(bw - 1, ly);
  }
  while (head < tail) {
    const cur = queue[head++]!;
    const ly = (cur / bw) | 0;
    const lx = cur - ly * bw;
    if (lx > 0) seed(lx - 1, ly);
    if (lx + 1 < bw) seed(lx + 1, ly);
    if (ly > 0) seed(lx, ly - 1);
    if (ly + 1 < bh) seed(lx, ly + 1);
  }
  markPockets(src, width, { x0, y0, width: bw, height: bh }, ext, queue, scale, { r: paperR, g: paperG, b: paperB });
  const ink = inkOnPaper(src, width, x0, y0, bw, bh, ext, queue, inkPx, paperR, paperG, paperB);
  for (let ly = 0; ly < bh; ly++) {
    let idx = ly * bw;
    let at = ((y0 + ly) * width + x0) * 4;
    for (let lx = 0; lx < bw; lx++, idx++, at += 4) {
      if (ext[idx] === 1 || ink[idx] === 1) continue;
      const r = src[at]!;
      const g = src[at + 1]!;
      const b = src[at + 2]!;
      const nearExt = (lx > 0 && ext[idx - 1] === 1) || (lx + 1 < bw && ext[idx + 1] === 1)
        || (ly > 0 && ext[idx - bw] === 1) || (ly + 1 < bh && ext[idx + bw] === 1);
      if (nearExt) {
        const dr = r > paperR ? r - paperR : paperR - r;
        const dg = g > paperG ? g - paperG : paperG - g;
        const db = b > paperB ? b - paperB : paperB - b;
        const dist = dr > dg ? (dr > db ? dr : db) : (dg > db ? dg : db);
        if (dist < 95) {
          const blend = Math.max(0, Math.min(1, (dist - 38) / 57));
          const inv = 1 - blend;
          out[at] = (out[at]! * inv + r * ART_DIM * blend + 0.5) | 0;
          out[at + 1] = (out[at + 1]! * inv + g * ART_DIM * blend + 0.5) | 0;
          out[at + 2] = (out[at + 2]! * inv + b * ART_DIM * blend + 0.5) | 0;
          continue;
        }
      }
      out[at] = ART_DIM_LUT[r]!;
      out[at + 1] = ART_DIM_LUT[g]!;
      out[at + 2] = ART_DIM_LUT[b]!;
    }
  }
}

/** Restores non-background coloured artwork inside `regions` onto a dark-inverted page buffer `out`. */
export function preserveArtRegions(
  src: Uint8ClampedArray,
  out: Uint8ClampedArray,
  width: number,
  height: number,
  pageSize: TonePageSize,
  regions: readonly Rect[],
  stats: PaperStats,
): void {
  const sx = width / Math.max(1, pageSize.width);
  const sy = height / Math.max(1, pageSize.height);
  const { paperR, paperG, paperB } = stats;
  const nearPaper = (at: number, limit: number): boolean => (
    Math.abs(src[at]! - paperR) < limit && Math.abs(src[at + 1]! - paperG) < limit && Math.abs(src[at + 2]! - paperB) < limit
  );
  for (const rect of regions) {
    const x0 = Math.max(0, Math.floor(rect[0] * sx));
    const y0 = Math.max(0, Math.floor(rect[1] * sy));
    const x1 = Math.min(width, Math.ceil(rect[2] * sx));
    const y1 = Math.min(height, Math.ceil(rect[3] * sy));
    const bw = x1 - x0;
    const bh = y1 - y0;
    if (bw < 8 || bh < 8) continue;
    let borderTotal = 0;
    let borderPaper = 0;
    const topRow = y0 * width;
    const botRow = (y1 - 1) * width;
    for (let x = x0; x < x1; x++) {
      borderTotal += 2;
      if (nearPaper((topRow + x) * 4, 42)) borderPaper++;
      if (nearPaper((botRow + x) * 4, 42)) borderPaper++;
    }
    for (let y = y0 + 1; y < y1 - 1; y++) {
      const row = y * width;
      borderTotal += 2;
      if (nearPaper((row + x0) * 4, 42)) borderPaper++;
      if (nearPaper((row + x1 - 1) * 4, 42)) borderPaper++;
    }
    const borderPaperShare = borderPaper / Math.max(1, borderTotal);
    let colorPx = 0;
    let totalPx = 0;
    const isx = Math.max(1, Math.floor(bw / 24));
    const isy = Math.max(1, Math.floor(bh / 24));
    for (let y = y0; y < y1; y += isy) {
      const row = y * width;
      for (let x = x0; x < x1; x += isx) {
        const at = (row + x) * 4;
        const r = src[at]!;
        const g = src[at + 1]!;
        const b = src[at + 2]!;
        totalPx++;
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        if (maxC - minC > 24) colorPx++;
      }
    }
    // Pure B&W ink drawings on light paper invert cleanly into white-on-charcoal line art.
    if (colorPx / Math.max(1, totalPx) < 0.03 && borderPaperShare > 0.5) continue;
    if (borderPaperShare < FRAMED_SHARE) {
      for (let y = y0; y < y1; y++) {
        let at = (y * width + x0) * 4;
        for (let x = x0; x < x1; x++, at += 4) {
          out[at] = ART_DIM_LUT[src[at]!]!;
          out[at + 1] = ART_DIM_LUT[src[at + 1]!]!;
          out[at + 2] = ART_DIM_LUT[src[at + 2]!]!;
        }
      }
    } else {
      preserveVignette(src, out, width, x0, y0, bw, bh, Math.max(4, INK_MAX_PT * sy), sy, borderPaperShare < VIGNETTE_SHARE ? GRAIN_LIMIT : PAPER_LIMIT, paperR, paperG, paperB);
    }
  }
}
