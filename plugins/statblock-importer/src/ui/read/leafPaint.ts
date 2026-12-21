import type { Rect } from '../../geometry/rect';
import { cropVisible, type CropInsets } from '../../read/pageCrop';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';
import { tonedBitmapSource } from '../common/drawTonedBitmap';
import { paintMarks, type PageMarks } from './leafMarks';
import type { Box, LeafFace } from './leafPlan';
import { STRIPS } from './leafShape';
import type { HighlightColours } from './paintHighlights';

/** Strips overlap by this much, in CSS pixels, so no seam shows between them. */
const SEAM = 1.5;
const MAX_PAGE_POOL = 1;
const MAX_STRIP_POOL = STRIPS * 2;

interface HostCanvasPool {
  readonly pages: HTMLCanvasElement[];
  readonly strips: HTMLCanvasElement[];
}

/** Per-host canvas pool so consecutive leaf turns reuse exact-sized GPU backing stores with zero canvas allocations. */
const hostPools = new WeakMap<HTMLElement, HostCanvasPool>();

export interface LeafCanvasLease {
  readonly takePage: (width: number, height: number) => HTMLCanvasElement;
  readonly takeStrip: (width: number, height: number) => HTMLCanvasElement;
  readonly release: () => void;
}

function poolOf(host: HTMLElement): HostCanvasPool {
  let pool = hostPools.get(host);
  if (!pool) {
    pool = { pages: [], strips: [] };
    hostPools.set(host, pool);
  }
  return pool;
}

function takeCanvas(bucket: HTMLCanvasElement[], doc: Document, width: number, height: number): HTMLCanvasElement {
  let match = -1;
  for (let i = bucket.length - 1; i >= 0; i--) {
    const candidate = bucket[i]!;
    if (candidate.width === width && candidate.height === height) {
      match = i;
      break;
    }
  }
  let canvas: HTMLCanvasElement;
  if (match >= 0) {
    canvas = bucket.splice(match, 1)[0]!;
  } else if (bucket.length > 0) {
    canvas = bucket.pop()!;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  } else {
    canvas = doc.createElement('canvas');
    canvas.className = 'asi-page-turn__picture';
    canvas.width = width;
    canvas.height = height;
  }
  return canvas;
}

/** Borrows pooled page/strip canvases for one leaf turn; `release()` detaches and returns them to `host`'s pool. */
export function borrowLeafCanvases(host: HTMLElement): LeafCanvasLease {
  const pool = poolOf(host);
  const doc = host.ownerDocument;
  const lentPages: HTMLCanvasElement[] = [];
  const lentStrips: HTMLCanvasElement[] = [];
  let released = false;
  return {
    takePage: (width, height) => {
      const canvas = takeCanvas(pool.pages, doc, width, height);
      lentPages.push(canvas);
      return canvas;
    },
    takeStrip: (width, height) => {
      const canvas = takeCanvas(pool.strips, doc, width, height);
      lentStrips.push(canvas);
      return canvas;
    },
    release: () => {
      if (released) return;
      released = true;
      for (const canvas of lentPages) {
        canvas.remove();
        if (pool.pages.length < MAX_PAGE_POOL) pool.pages.push(canvas);
        else {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
      for (const canvas of lentStrips) {
        canvas.remove();
        if (pool.strips.length < MAX_STRIP_POOL) pool.strips.push(canvas);
        else {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
      lentPages.length = 0;
      lentStrips.length = 0;
    },
  };
}

/** Frees pooled leaf canvases when a spread unmounts so closed books hold zero GPU textures. */
export function releaseLeafPool(host: HTMLElement | null): void {
  if (!host) return;
  const pool = hostPools.get(host);
  if (!pool) return;
  for (const canvas of pool.pages) {
    canvas.width = 0;
    canvas.height = 0;
  }
  for (const canvas of pool.strips) {
    canvas.width = 0;
    canvas.height = 0;
  }
  hostPools.delete(host);
}

/** A page's marks as its pictures paint them; their colours are read once, where the first is painted. */
export interface LeafMarks {
  readonly of: PageMarks;
  readonly colours: () => HighlightColours;
}

/** A prepared page image ready to draw (whole or sliced into strips), already toned and with its pixel crop window. */
export interface FaceImage {
  readonly source: CanvasImageSource;
  readonly fullWidth: number;
  readonly cropX: number;
  readonly cropY: number;
  readonly cropW: number;
  readonly cropH: number;
}

export function placeLeafBox(element: HTMLElement, box: Box): void {
  element.style.left = `${box.left}px`;
  element.style.top = `${box.top}px`;
  element.style.width = `${box.width}px`;
  element.style.height = `${box.height}px`;
}

export const leafPart = (parent: HTMLElement, cls: string): HTMLDivElement => parent.createDiv({ cls });

export function prepareFaceImage(
  bitmap: PageBitmap | null,
  tone: PageTone,
  crop: CropInsets,
  pageSize?: { readonly width: number; readonly height: number },
  artRects?: readonly Rect[],
): FaceImage | null {
  if (!bitmap) return null;
  const source = tonedBitmapSource(bitmap, tone, pageSize, artRects);
  if (!source) return null;
  const visible = cropVisible(crop);
  return {
    source,
    fullWidth: bitmap.width,
    cropX: crop.left * bitmap.width,
    cropY: crop.top * bitmap.height,
    cropW: visible.width * bitmap.width,
    cropH: visible.height * bitmap.height,
  };
}

/** A page's picture with its `marks`, or plain paper of `paper`. */
export function paintLeafPage(
  parent: HTMLElement,
  image: FaceImage | null,
  paper: string,
  marks: LeafMarks | null,
  tone: PageTone,
  canvases?: LeafCanvasLease,
): void {
  if (image) {
    const w = Math.max(1, Math.round(image.cropW));
    const h = Math.max(1, Math.round(image.cropH));
    const canvas = canvases ? canvases.takePage(w, h) : parent.createEl('canvas', { cls: 'asi-page-turn__picture' });
    if (!canvases) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) {
      if (canvases) parent.append(canvas);
      ctx.drawImage(image.source, image.cropX, image.cropY, image.cropW, image.cropH, 0, 0, canvas.width, canvas.height);
      if (marks) paintMarks(canvas, marks.of, marks.colours, 0, image.fullWidth / marks.of.width, { x: image.cropX, y: image.cropY }, tone);
      return;
    }
    if (!canvases) canvas.remove();
  }
  leafPart(parent, 'asi-page-turn__paper').style.backgroundColor = paper;
}

/**
 * The part of `face` a strip carries, from `x0` to `x1` from the hinge: the face seen at 180 is turned over in place,
 * so it carries its page's columns the other way round.
 */
export function paintStripFace(
  parent: HTMLElement,
  face: LeafFace,
  at: 0 | 180,
  x0: number,
  x1: number,
  image: FaceImage | null,
  paper: string,
  marks: LeafMarks | null,
  tone: PageTone,
  canvases?: LeafCanvasLease,
): HTMLDivElement | null {
  const { box } = face;
  const far = box.left + box.width;
  const [from, to] = at === 0 ? [x0 - box.left, x1 - box.left] : [far - x1, far - x0];
  const low = Math.max(0, from - SEAM);
  const high = Math.min(box.width, to + SEAM);
  if (high <= low) return null;
  const element = leafPart(parent, 'asi-page-turn__face');
  placeLeafBox(element, { left: (at === 0 ? box.left + low : far - high) - x0, top: box.top, width: high - low, height: box.height });
  if (at === 180) element.dataset.back = '';
  // The page's edges it carries have the page's corners; turned over in place, a face seen at 180 has them the same way round.
  const round = [low === 0 && 'left', high === box.width && 'right'].filter(Boolean).join(' ');
  if (round) element.dataset.round = round;
  if (image) {
    const scale = image.cropW / box.width;
    const sliceX = low * scale;
    const sliceW = (high - low) * scale;
    const w = Math.max(1, Math.round(sliceW));
    const h = Math.max(1, Math.round(image.cropH));
    const canvas = canvases ? canvases.takeStrip(w, h) : element.createEl('canvas', { cls: 'asi-page-turn__picture' });
    if (canvases) element.append(canvas);
    else {
      canvas.width = w;
      canvas.height = h;
    }
    canvas.getContext('2d', { alpha: false })?.drawImage(image.source, image.cropX + sliceX, image.cropY, sliceW, image.cropH, 0, 0, canvas.width, canvas.height);
    if (marks) paintMarks(canvas, marks.of, marks.colours, sliceX, image.fullWidth / marks.of.width, { x: image.cropX, y: image.cropY }, tone);
  } else {
    leafPart(element, 'asi-page-turn__paper').style.backgroundColor = paper;
  }
  return element;
}
