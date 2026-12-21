import type { DisplayList, PDFPage, Page, Pixmap } from 'mupdf';
import type { Rect } from '../geometry/rect';
import type { Mupdf } from './mupdfLoader';
import type { GrayImage } from '../scan/scanTypes';
import type { RenderedImage } from './pdfTypes';

export interface RegionRender {
  readonly rect: Rect;
  readonly scale: number;
}

/** Renders pages, page regions and single glyphs to plain pixels; every MuPDF object is freed. */

/** Largest side of a render, in pixels, so one call cannot ask for gigabytes. */
export const MAX_RENDER_SIDE = 8192;

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

function rgbToRgba(source: Uint8Array | Uint8ClampedArray, width: number, height: number, stride: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  if (IS_LITTLE_ENDIAN) {
    const out = new Uint32Array(rgba.buffer);
    if (stride === width * 3) {
      for (let i = 0, from = 0, len = out.length; i < len; i++, from += 3) {
        out[i] = source[from]! | (source[from + 1]! << 8) | (source[from + 2]! << 16) | 0xff000000;
      }
    } else {
      for (let y = 0; y < height; y++) {
        let from = y * stride;
        let outIndex = y * width;
        const end = outIndex + width;
        for (; outIndex < end; outIndex++, from += 3) {
          out[outIndex] = source[from]! | (source[from + 1]! << 8) | (source[from + 2]! << 16) | 0xff000000;
        }
      }
    }
    return rgba;
  }
  for (let y = 0; y < height; y++) {
    let from = y * stride;
    let to = y * width * 4;
    for (let x = 0; x < width; x++) {
      rgba[to] = source[from]!;
      rgba[to + 1] = source[from + 1]!;
      rgba[to + 2] = source[from + 2]!;
      rgba[to + 3] = 255;
      from += 3;
      to += 4;
    }
  }
  return rgba;
}

/**
 * A render's pixels as RGBA. MuPDF's component count (`n`) already includes alpha, so it is the step
 * from one pixel to the next; a gray pixmap is spread over the three colours. A pixmap with alpha holds
 * its colours premultiplied, and `ImageData` takes them straight, so they are divided by it.
 */
export function toRgba(pixmap: Pixmap): RenderedImage {
  const width = pixmap.getWidth();
  const height = pixmap.getHeight();
  const stride = pixmap.getStride();
  const step = pixmap.getNumberOfComponents();
  const alphaCount = pixmap.getAlpha();
  const source = pixmap.getPixels();
  if (alphaCount === 0 && step === 3) {
    return { width, height, rgba: rgbToRgba(source, width, height, stride) };
  }
  const colours = step - alphaCount;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    let from = y * stride;
    let to = y * width * 4;
    for (let x = 0; x < width; x++) {
      const alpha = colours < step ? source[from + colours] ?? 0 : 255;
      const straight = alpha === 255 ? 1 : alpha === 0 ? 0 : 255 / alpha;
      const red = source[from] ?? 0;
      rgba[to] = red * straight;
      rgba[to + 1] = (colours >= 3 ? source[from + 1] ?? 0 : red) * straight;
      rgba[to + 2] = (colours >= 3 ? source[from + 2] ?? 0 : red) * straight;
      rgba[to + 3] = alpha;
      from += step;
      to += 4;
    }
  }
  return { width, height, rgba };
}

/** Pixel size of a region rendered at `scale`, capped at `MAX_RENDER_SIDE`. */
export function regionPixmapSize(rect: Rect, scale: number): readonly [number, number] {
  return [
    Math.max(1, Math.min(MAX_RENDER_SIDE, Math.ceil((rect[2] - rect[0]) * scale))),
    Math.max(1, Math.min(MAX_RENDER_SIDE, Math.ceil((rect[3] - rect[1]) * scale))),
  ];
}

function renderFromTarget(mupdf: Mupdf, target: Pick<Page | DisplayList, 'run'>, rect: Rect, scale: number): RenderedImage {
  const [width, height] = regionPixmapSize(rect, scale);
  const matrix = mupdf.Matrix.concat(mupdf.Matrix.translate(-rect[0], -rect[1]), mupdf.Matrix.scale(scale, scale));
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false);
  try {
    pixmap.clear(255);
    const device = new mupdf.DrawDevice(matrix, pixmap);
    try {
      target.run(device, mupdf.Matrix.identity);
      device.close();
    } finally {
      device.destroy();
    }
    return toRgba(pixmap);
  } finally {
    pixmap.destroy();
  }
}

export function renderRegion(mupdf: Mupdf, page: Page | PDFPage, rect: Rect, scale: number): RenderedImage {
  return renderFromTarget(mupdf, page, rect, scale);
}

/** Renders several regions of one page through a single display list so MuPDF parses the page stream once. */
export function renderRegions(mupdf: Mupdf, page: Page | PDFPage, regions: readonly RegionRender[]): RenderedImage[] {
  if (regions.length <= 1) return regions.map(({ rect, scale }) => renderFromTarget(mupdf, page, rect, scale));
  const list = page.toDisplayList(false);
  try {
    return regions.map(({ rect, scale }) => renderFromTarget(mupdf, list, rect, scale));
  } finally {
    list.destroy();
  }
}

/**
 * The whole page on white as luminance, `width` pixels wide (fewer where its height would pass
 * `MAX_RENDER_SIDE`). The pixels are copied out of MuPDF's heap once, into a buffer of their own.
 */
export function renderPageGray(mupdf: Mupdf, page: Page | PDFPage, width: number): GrayImage {
  const [x0, y0, x1, y1] = page.getBounds();
  const pageWidth = Math.max(1, x1 - x0);
  const pageHeight = Math.max(1, y1 - y0);
  const scale = Math.min(Math.max(1, Math.min(MAX_RENDER_SIDE, Math.round(width))) / pageWidth, MAX_RENDER_SIDE / pageHeight);
  const pixelWidth = Math.max(1, Math.round(pageWidth * scale));
  const pixelHeight = Math.max(1, Math.round(pageHeight * scale));
  const matrix = mupdf.Matrix.concat(mupdf.Matrix.translate(-x0, -y0), mupdf.Matrix.scale(scale, scale));
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, pixelWidth, pixelHeight], false);
  try {
    pixmap.clear(255);
    const device = new mupdf.DrawDevice(matrix, pixmap);
    try {
      page.run(device, mupdf.Matrix.identity);
      device.close();
    } finally {
      device.destroy();
    }
    const stride = pixmap.getStride();
    const source = pixmap.getPixels();
    const data = new Uint8Array(pixelWidth * pixelHeight);
    if (stride === pixelWidth) data.set(source.subarray(0, data.length));
    else for (let y = 0; y < pixelHeight; y++) data.set(source.subarray(y * stride, y * stride + pixelWidth), y * pixelWidth);
    return { width: pixelWidth, height: pixelHeight, data };
  } finally {
    pixmap.destroy();
  }
}
