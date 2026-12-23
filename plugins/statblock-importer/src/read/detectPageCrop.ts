import { rectArea, type Rect } from '../geometry/rect';
import type { ImageDraw } from '../source/pdfTypes';
import type { PageBitmap } from '../worker/protocol';
import { clampInsets, MAX_AUTO_INSET, NO_CROP, roundInset, type CropInsets, type CropPageSize } from './pageCrop';
import { BACKGROUND_SHARE, JOIN_PT } from './pagePictures';

/**
 * Automatic margin detection for a book: samples up to 8 interior pages using text line boxes and
 * non-background image draws (with a pixel ink-bounds fallback for scanned or vector-only pages),
 * takes the outermost union so wider pages are never clipped, and keeps a 2.5% breathing margin.
 */

export interface NormalizedBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface CropTextLine {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly text: string;
}

export interface CropDocument {
  readonly info: { readonly pageCount: number };
  pageSize(page: number): CropPageSize;
  pageText(page: number): Promise<readonly CropTextLine[]>;
  imageDraws?(page: number): Promise<readonly ImageDraw[]>;
  regionImage?(page: number, rect: Rect, scale: number): Promise<PageBitmap>;
}

const BREATHING_MARGIN = 0.025;
const FULL_BLEED_SHARE = 0.92;
const MIN_EFFECTIVE_INSET = 0.005;
const MAX_SAMPLE_PAGES = 8;
const MAX_CANDIDATE_PAGES = 12;
const PIXEL_SAMPLE_LONG_SIDE = 220;
const INK_THRESHOLD = 28;

/** Picks up to `MAX_CANDIDATE_PAGES` interior pages (skipping cover page 0 when possible) spanning odd and even pages. */
export function samplePagesForCrop(pageCount: number): number[] {
  if (pageCount <= 0) return [];
  if (pageCount === 1) return [0];
  const start = 1;
  const end = pageCount >= 6 ? pageCount - 2 : pageCount - 1;
  const count = end - start + 1;
  if (count <= MAX_CANDIDATE_PAGES) return Array.from({ length: count }, (_, i) => start + i);
  const picked: number[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < MAX_CANDIDATE_PAGES; i++) {
    const page = start + Math.round((i * (count - 1)) / (MAX_CANDIDATE_PAGES - 1));
    if (!seen.has(page)) {
      seen.add(page);
      picked.push(page);
    }
  }
  return picked;
}

function nonBackgroundImageBoxes(draws: readonly ImageDraw[], size: CropPageSize): Rect[] {
  const pageArea = Math.max(1, size.width * size.height);
  const isBackground = (rect: Rect): boolean => rectArea(rect) / pageArea > BACKGROUND_SHARE;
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
      const idx = next.findIndex((other) => {
        const gapX = Math.max(other[0], box[0]) - Math.min(other[2], box[2]);
        const gapY = Math.max(other[1], box[1]) - Math.min(other[3], box[3]);
        const edge = (gap: number): boolean => gap >= -JOIN_PT && gap <= JOIN_PT;
        return (edge(gapX) && gapY < -JOIN_PT) || (edge(gapY) && gapX < -JOIN_PT);
      });
      if (idx < 0) next.push(box);
      else {
        const other = next[idx]!;
        next[idx] = [Math.min(other[0], box[0]), Math.min(other[1], box[1]), Math.max(other[2], box[2]), Math.max(other[3], box[3])];
        changed = true;
      }
    }
    groups = next;
  }
  return groups.filter((rect) => !isBackground(rect));
}

/** Normalized content bounding box on one page from its text lines and non-background image draws, or `null` when empty. */
export function pageContentBox(size: CropPageSize, lines: readonly CropTextLine[], draws: readonly ImageDraw[]): NormalizedBox | null {
  if (size.width <= 0 || size.height <= 0) return null;
  let minX = size.width;
  let minY = size.height;
  let maxX = 0;
  let maxY = 0;
  let found = false;
  const include = (x0: number, y0: number, x1: number, y1: number): void => {
    const cx0 = Math.max(0, Math.min(size.width, x0));
    const cy0 = Math.max(0, Math.min(size.height, y0));
    const cx1 = Math.max(0, Math.min(size.width, x1));
    const cy1 = Math.max(0, Math.min(size.height, y1));
    if (cx1 <= cx0 || cy1 <= cy0) return;
    minX = Math.min(minX, cx0);
    minY = Math.min(minY, cy0);
    maxX = Math.max(maxX, cx1);
    maxY = Math.max(maxY, cy1);
    found = true;
  };
  for (const line of lines) {
    if (line.text.trim().length === 0) continue;
    include(line.x0, line.y0, line.x1, line.y1);
  }
  for (const rect of nonBackgroundImageBoxes(draws, size)) {
    include(rect[0], rect[1], rect[2], rect[3]);
  }
  if (!found) return null;
  return { left: minX / size.width, top: minY / size.height, right: maxX / size.width, bottom: maxY / size.height };
}

function medianChannel(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 255;
}

/** Pixel ink-bounding-box fallback for scanned or vector-only pages with no text layer. */
export function pixelContentBox(rgba: Uint8ClampedArray, width: number, height: number): NormalizedBox | null {
  if (width < 4 || height < 4 || rgba.length < width * height * 4) return null;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const sample = (x: number, y: number): void => {
    const at = (y * width + x) * 4;
    rs.push(rgba[at]!);
    gs.push(rgba[at + 1]!);
    bs.push(rgba[at + 2]!);
  };
  const stepX = Math.max(1, Math.floor(width / 32));
  const stepY = Math.max(1, Math.floor(height / 32));
  for (let x = 0; x < width; x += stepX) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += stepY) {
    sample(0, y);
    sample(width - 1, y);
  }
  const bgR = medianChannel(rs);
  const bgG = medianChannel(gs);
  const bgB = medianChannel(bs);
  const rowHits = new Uint32Array(height);
  const colHits = new Uint32Array(width);
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      const at = row + x * 4;
      const dist = Math.max(Math.abs(rgba[at]! - bgR), Math.abs(rgba[at + 1]! - bgG), Math.abs(rgba[at + 2]! - bgB));
      if (dist > INK_THRESHOLD) {
        rowHits[y] = (rowHits[y] ?? 0) + 1;
        colHits[x] = (colHits[x] ?? 0) + 1;
      }
    }
  }
  const minHits = Math.max(2, Math.floor(Math.min(width, height) * 0.004));
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let x = 0; x < width; x++) {
    if ((colHits[x] ?? 0) >= minHits) {
      if (minX === width) minX = x;
      maxX = x;
    }
  }
  for (let y = 0; y < height; y++) {
    if ((rowHits[y] ?? 0) >= minHits) {
      if (minY === height) minY = y;
      maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return { left: minX / width, top: minY / height, right: (maxX + 1) / width, bottom: (maxY + 1) / height };
}

/** Computes safe auto-crop insets from the union of sampled page content boxes. */
export function insetsFromBoxes(boxes: readonly NormalizedBox[]): CropInsets {
  if (boxes.length === 0) return NO_CROP;
  let left = 1;
  let top = 1;
  let right = 0;
  let bottom = 0;
  for (const box of boxes) {
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.right);
    bottom = Math.max(bottom, box.bottom);
  }
  if (right <= left || bottom <= top) return NO_CROP;
  if ((right - left) * (bottom - top) > FULL_BLEED_SHARE) return NO_CROP;
  const trim = (raw: number): number => {
    const safe = Math.min(MAX_AUTO_INSET, Math.max(0, raw - BREATHING_MARGIN));
    return safe < MIN_EFFECTIVE_INSET ? 0 : roundInset(safe);
  };
  return clampInsets({ top: trim(top), right: trim(1 - right), bottom: trim(1 - bottom), left: trim(left) }, MAX_AUTO_INSET);
}

function bitmapPixels(bitmap: PageBitmap): Uint8ClampedArray | null {
  if (bitmap.rgba) return bitmap.rgba;
  if (!bitmap.bitmap || typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(bitmap.bitmap, 0, 0);
  return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

async function samplePagePixels(document: CropDocument, page: number, size: CropPageSize): Promise<NormalizedBox | null> {
  if (!document.regionImage || size.width <= 0 || size.height <= 0) return null;
  const scale = Math.min(0.5, PIXEL_SAMPLE_LONG_SIDE / Math.max(size.width, size.height));
  if (scale <= 0) return null;
  const bitmap = await document.regionImage(page, [0, 0, size.width, size.height], scale).catch(() => null);
  if (!bitmap) return null;
  try {
    const rgba = bitmapPixels(bitmap);
    return rgba ? pixelContentBox(rgba, bitmap.width, bitmap.height) : null;
  } finally {
    bitmap.bitmap?.close();
  }
}

/** Lazily measures safe normalized margin insets across up to 8 interior pages of `document`. */
export async function detectBookCrop(document: CropDocument): Promise<CropInsets> {
  const candidates = samplePagesForCrop(document.info.pageCount);
  const boxes: NormalizedBox[] = [];
  for (const page of candidates) {
    if (boxes.length >= MAX_SAMPLE_PAGES) break;
    const size = document.pageSize(page);
    if (size.width <= 0 || size.height <= 0) continue;
    const [lines, draws] = await Promise.all([
      document.pageText(page).catch(() => []),
      document.imageDraws ? document.imageDraws(page).catch(() => []) : Promise.resolve([]),
    ]);
    const box = pageContentBox(size, lines, draws) ?? (await samplePagePixels(document, page, size));
    if (box) boxes.push(box);
  }
  return insetsFromBoxes(boxes);
}
