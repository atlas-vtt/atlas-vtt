import type { Rect } from '../../geometry/rect';
import { cropVisible, type CropInsets } from '../../read/pageCrop';
import type { PageTone } from '../../read/readerTypes';
import type { PageBitmap } from '../../worker/protocol';
import { tonedBitmapSource } from '../common/drawTonedBitmap';
import { paintMarks, type PageMarks } from './leafMarks';
import type { Box, LeafFace } from './leafPlan';
import type { HighlightColours } from './paintHighlights';

/** Strips overlap by this much, in CSS pixels, so no seam shows between them. */
const SEAM = 1.5;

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
export function paintLeafPage(parent: HTMLElement, image: FaceImage | null, paper: string, marks: LeafMarks | null, tone: PageTone): void {
  if (image) {
    const canvas = parent.createEl('canvas', { cls: 'asi-page-turn__picture' });
    canvas.width = Math.max(1, Math.round(image.cropW));
    canvas.height = Math.max(1, Math.round(image.cropH));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) {
      ctx.drawImage(image.source, image.cropX, image.cropY, image.cropW, image.cropH, 0, 0, canvas.width, canvas.height);
      if (marks) paintMarks(canvas, marks.of, marks.colours(), 0, image.fullWidth / marks.of.width, { x: image.cropX, y: image.cropY }, tone);
      return;
    }
    canvas.remove();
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
    const canvas = element.createEl('canvas', { cls: 'asi-page-turn__picture' });
    canvas.width = Math.max(1, Math.round(sliceW));
    canvas.height = Math.max(1, Math.round(image.cropH));
    canvas.getContext('2d', { alpha: false })?.drawImage(image.source, image.cropX + sliceX, image.cropY, sliceW, image.cropH, 0, 0, canvas.width, canvas.height);
    if (marks) paintMarks(canvas, marks.of, marks.colours(), sliceX, image.fullWidth / marks.of.width, { x: image.cropX, y: image.cropY }, tone);
  } else {
    leafPart(element, 'asi-page-turn__paper').style.backgroundColor = paper;
  }
  return element;
}
