import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import type { PageBitmap } from '../../worker/protocol';
import type { PageSize } from '../read/placed';
import { maxPageScale } from '../read/spreadZoom';

/**
 * Shared PDF region rendering, multi-slice edge-to-edge stitching, and WebP/PNG encoding for reader capture tools
 * (handouts and library maps). Renders directly from MuPDF so CSS gutters, spine shadows, and reader overlays never
 * enter the captured image.
 */

/** Pixels per point of a page at 100%, as readers of PDFs take it: 96 CSS pixels per 72-point inch. */
export const AT_100 = 96 / 72;
/** WebP encoding quality that keeps fine print and map grid lines clean. */
export const WEBP_QUALITY = 0.92;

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

/** Encodes a single `PageBitmap` as WebP bytes (falling back to PNG where unsupported). */
export async function encodeBitmap(bitmap: PageBitmap, quality = WEBP_QUALITY): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the captured image.');
  drawBitmap(context, bitmap, 0, 0);
  return (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer();
}

/**
 * Stitches one or more bitmaps edge-to-edge from left to right onto a single `OffscreenCanvas` with zero seam gap.
 * When all bitmaps share the same vertical offset, the canvas trims to their common minimum height so 1px rounding
 * differences never leave a blank sliver along the bottom edge.
 */
export async function stitchBitmaps(parts: readonly StitchedBitmap[], quality = WEBP_QUALITY): Promise<ArrayBuffer> {
  if (parts.length === 0) throw new Error('No bitmaps to stitch.');
  if (parts.length === 1) return encodeBitmap(parts[0]!.bitmap, quality);

  const offsets = parts.map((part) => Math.round(part.offsetY ?? 0));
  const aligned = offsets.every((offset) => offset === offsets[0]);
  const width = parts.reduce((sum, part) => sum + part.bitmap.width, 0);
  const minOffset = Math.min(...offsets);
  const height = aligned
    ? Math.max(1, Math.min(...parts.map((part) => part.bitmap.height)))
    : Math.max(1, ...parts.map((part, index) => (offsets[index]! - minOffset) + part.bitmap.height));

  const canvas = new OffscreenCanvas(Math.max(1, width), height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the stitched image.');
  let x = 0;
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!;
    drawBitmap(context, part.bitmap, x, aligned ? 0 : offsets[index]! - minOffset);
    x += part.bitmap.width;
  }
  return (await canvas.convertToBlob({ type: 'image/webp', quality })).arrayBuffer();
}

/** Renders every slice from the PDF worker at one consistent scale, stitches them edge-to-edge, and encodes as WebP. */
export async function captureSlices(
  document: Pick<PdfDocument, 'regionImage' | 'pageSize'>,
  slices: readonly CaptureSlice[],
  totalWidth: number,
  totalHeight: number,
  spec: CaptureSpec,
): Promise<ArrayBuffer> {
  if (slices.length === 0) throw new Error('No page area to capture.');
  const scale = captureScale(totalWidth, totalHeight, slices.map((slice) => slice.pageSize), spec);
  const bitmaps = await Promise.all(slices.map((slice) => document.regionImage(slice.page, slice.rect, scale, slice.draws)));
  try {
    return await stitchBitmaps(
      bitmaps.map((bitmap, index) => ({ bitmap, offsetY: (slices[index]?.offsetY ?? 0) * scale })),
      spec.quality ?? WEBP_QUALITY,
    );
  } finally {
    for (const bitmap of bitmaps) bitmap.bitmap?.close();
  }
}
