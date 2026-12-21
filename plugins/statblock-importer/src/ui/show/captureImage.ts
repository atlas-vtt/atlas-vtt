import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import type { PageBitmap } from '../../worker/protocol';
import type { PageSize } from '../read/placed';
import { maxPageScale } from '../read/spreadZoom';

/**
 * Shared PDF region rendering, multi-slice edge-to-edge stitching, lossless quarter-turn rotation, and WebP/PNG
 * encoding for reader capture tools (handouts and library maps). Renders directly from MuPDF so CSS gutters, spine
 * shadows, and reader overlays never enter the captured image.
 */

/** Pixels per point of a page at 100%, as readers of PDFs take it: 96 CSS pixels per 72-point inch. */
export const AT_100 = 96 / 72;
/** WebP encoding quality that keeps fine print and map grid lines clean. */
export const WEBP_QUALITY = 0.92;

/** Clockwise rotation in 90-degree increments. */
export type QuarterTurns = 0 | 90 | 180 | 270;

export function rotateQuarter(current: QuarterTurns, step: 1 | -1): QuarterTurns {
  return (((current + step * 90) % 360) + 360) % 360 as QuarterTurns;
}

export interface CaptureSpec {
  /** Multiplier over 100% scale (e.g. 3 for handouts, 4 for VTT battle maps). */
  readonly sharpness: number;
  /** Maximum pixel length of the longer output side. */
  readonly longSide: number;
  readonly quality?: number;
}

/** One page's portion of a single-page or two-page spread capture. */
export interface CaptureSlice {
  readonly page: number;
  readonly pageSize: PageSize;
  readonly rect: Rect;
  /** Vertical offset in spread points relative to the top of the overall selection. */
  readonly offsetY?: number;
  /** Embedded image draw indices to isolate on single-page picture clicks. */
  readonly draws?: readonly number[];
}

export interface StitchedBitmap {
  readonly bitmap: PageBitmap;
  /** Vertical pixel offset from the top of the overall selection (defaults to 0). */
  readonly offsetY?: number;
}

/** One consistent pixels-per-point scale for a capture covering `width × height` points across `pages`. */
export function captureScale(width: number, height: number, pages: readonly PageSize[], spec: CaptureSpec): number {
  const long = Math.max(width, height, 1);
  const cap = pages.length > 0 ? Math.min(...pages.map(maxPageScale)) : spec.sharpness * AT_100;
  return Math.min(spec.sharpness * AT_100, spec.longSide / long, cap);
}

function drawBitmap(context: OffscreenCanvasRenderingContext2D, bitmap: PageBitmap, x: number, y: number): void {
  if (bitmap.bitmap) context.drawImage(bitmap.bitmap, x, y);
  else if (bitmap.rgba) context.putImageData(new ImageData(new Uint8ClampedArray(bitmap.rgba), bitmap.width, bitmap.height), x, y);
}

/** Rotates `source` by `rotation` clockwise quarter-turns onto a fresh `OffscreenCanvas` (returns `source` for 0°). */
export function rotateCanvas(source: OffscreenCanvas, rotation: QuarterTurns): OffscreenCanvas {
  if (rotation === 0) return source;
  const swapped = rotation === 90 || rotation === 270;
  const out = new OffscreenCanvas(swapped ? source.height : source.width, swapped ? source.width : source.height);
  const context = out.getContext('2d');
  if (!context) throw new Error('No drawing surface for rotating the captured image.');
  context.translate(out.width / 2, out.height / 2);
  context.rotate((rotation * Math.PI) / 180);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

/** Stitches one or more bitmaps edge-to-edge from left to right onto a single `OffscreenCanvas`, optionally rotated. */
export function stitchCanvas(parts: readonly StitchedBitmap[], rotation: QuarterTurns = 0): OffscreenCanvas {
  if (parts.length === 0) throw new Error('No bitmaps to stitch.');
  let canvas: OffscreenCanvas;
  if (parts.length === 1) {
    const only = parts[0]!.bitmap;
    canvas = new OffscreenCanvas(Math.max(1, only.width), Math.max(1, only.height));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No drawing surface for the captured image.');
    drawBitmap(context, only, 0, 0);
  } else {
    const offsets = parts.map((part) => Math.round(part.offsetY ?? 0));
    const aligned = offsets.every((offset) => offset === offsets[0]);
    const width = parts.reduce((sum, part) => sum + part.bitmap.width, 0);
    const minOffset = Math.min(...offsets);
    const height = aligned
      ? Math.max(1, Math.min(...parts.map((part) => part.bitmap.height)))
      : Math.max(1, ...parts.map((part, index) => (offsets[index]! - minOffset) + part.bitmap.height));

    canvas = new OffscreenCanvas(Math.max(1, width), height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No drawing surface for the stitched image.');
    let x = 0;
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index]!;
      drawBitmap(context, part.bitmap, x, aligned ? 0 : offsets[index]! - minOffset);
      x += part.bitmap.width;
    }
  }
  if (rotation === 0) return canvas;
  const rotated = rotateCanvas(canvas, rotation);
  canvas.width = 0;
  canvas.height = 0;
  return rotated;
}

/** Encodes a single `PageBitmap` as WebP bytes (falling back to PNG where unsupported), optionally rotated. */
export async function encodeBitmap(bitmap: PageBitmap, quality = WEBP_QUALITY, rotation: QuarterTurns = 0): Promise<ArrayBuffer> {
  const canvas = stitchCanvas([{ bitmap }], rotation);
  try {
    return await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Stitches one or more bitmaps edge-to-edge from left to right onto a single `OffscreenCanvas` with zero seam gap,
 * optionally rotates by quarter-turns, and encodes as WebP.
 */
export async function stitchBitmaps(parts: readonly StitchedBitmap[], quality = WEBP_QUALITY, rotation: QuarterTurns = 0): Promise<ArrayBuffer> {
  const canvas = stitchCanvas(parts, rotation);
  try {
    return await (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** Renders and stitches every slice from the PDF worker onto an `OffscreenCanvas` at one consistent scale. */
export async function renderSlicesCanvas(
  document: Pick<PdfDocument, 'regionImage' | 'pageSize'>,
  slices: readonly CaptureSlice[],
  totalWidth: number,
  totalHeight: number,
  spec: CaptureSpec,
  rotation: QuarterTurns = 0,
): Promise<OffscreenCanvas> {
  if (slices.length === 0) throw new Error('No page area to capture.');
  const scale = captureScale(totalWidth, totalHeight, slices.map((slice) => slice.pageSize), spec);
  const bitmaps = await Promise.all(slices.map((slice) => document.regionImage(slice.page, slice.rect, scale, slice.draws)));
  try {
    return stitchCanvas(
      bitmaps.map((bitmap, index) => ({ bitmap, offsetY: (slices[index]?.offsetY ?? 0) * scale })),
      rotation,
    );
  } finally {
    for (const bitmap of bitmaps) bitmap.bitmap?.close();
  }
}

/** Renders every slice from the PDF worker at one consistent scale, stitches them edge-to-edge, rotates, and encodes as WebP. */
export async function captureSlices(
  document: Pick<PdfDocument, 'regionImage' | 'pageSize'>,
  slices: readonly CaptureSlice[],
  totalWidth: number,
  totalHeight: number,
  spec: CaptureSpec,
  rotation: QuarterTurns = 0,
): Promise<ArrayBuffer> {
  const canvas = await renderSlicesCanvas(document, slices, totalWidth, totalHeight, spec, rotation);
  try {
    return await (await canvas.convertToBlob({ type: 'image/webp', quality: spec.quality ?? WEBP_QUALITY })).arrayBuffer();
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
