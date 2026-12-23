import { findOpening, type FoundOpening } from './findOpening';

/** The longest side a picture is measured at: the opening is a fraction of the picture, which more pixels hardly change. */
const MEASURE_SIDE = 1024;

/** A part of a sheet, in its pixels. */
export interface SheetFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface MeasureRequest {
  readonly id: number;
  readonly picture: Blob;
  /** Also give the picture's first frame as a still (an animated picture). */
  readonly still?: boolean;
  /** Measure, and give as the still, only this part of the picture (a ring of a sheet). */
  readonly crop?: SheetFrame;
  /** Give this part of the picture as well (a sheet's background for the ring). */
  readonly background?: SheetFrame;
}

/** What was found in the picture; `found` null where it has no opening. Pictures are lossless WebP, the shape a PNG. */
export interface Measured {
  readonly found: (Omit<FoundOpening, 'shape'> & { readonly shape?: Blob }) | null;
  readonly still?: Blob;
  readonly background?: Blob;
}

async function cut(source: ImageBitmap, frame: SheetFrame): Promise<Blob> {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(frame.w)), Math.max(1, Math.round(frame.h)));
  canvas.getContext('2d')!.drawImage(source, frame.x, frame.y, frame.w, frame.h, 0, 0, canvas.width, canvas.height);
  return canvas.convertToBlob({ type: 'image/webp', quality: 1 });
}

/** The picture's transparency at most `MEASURE_SIDE` pixels long, from `frame` of it. */
function alphaOf(source: ImageBitmap, frame: SheetFrame): { alpha: Uint8Array; width: number; height: number; context: OffscreenCanvasRenderingContext2D; canvas: OffscreenCanvas } {
  const scale = Math.min(1, MEASURE_SIDE / Math.max(frame.w, frame.h));
  const width = Math.max(1, Math.round(frame.w * scale));
  const height = Math.max(1, Math.round(frame.h * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No 2D context to measure the ring in');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, frame.x, frame.y, frame.w, frame.h, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const alpha = new Uint8Array(width * height);
  for (let index = 0; index < alpha.length; index++) alpha[index] = pixels[index * 4 + 3]!;
  return { alpha, width, height, context, canvas };
}

async function shapePicture(shape: Uint8Array, width: number, height: number, context: OffscreenCanvasRenderingContext2D, canvas: OffscreenCanvas): Promise<Blob> {
  const mask = context.createImageData(width, height);
  for (let index = 0; index < shape.length; index++) {
    mask.data.fill(255, index * 4, index * 4 + 3);
    mask.data[index * 4 + 3] = shape[index]!;
  }
  context.clearRect(0, 0, width, height);
  context.putImageData(mask, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

/** Decodes the picture, reads its transparency and finds its opening (`findOpening`); cuts and encodes what the request asks for. Runs in a worker or a browser test. */
export async function measureRing(request: Omit<MeasureRequest, 'id'>): Promise<Measured> {
  const source = await createImageBitmap(request.picture);
  try {
    const frame = request.crop ?? { x: 0, y: 0, w: source.width, h: source.height };
    const still = request.still || request.crop ? await cut(source, frame) : undefined;
    const background = request.background ? await cut(source, request.background) : undefined;
    const { alpha, width, height, context, canvas } = alphaOf(source, frame);
    const opening = findOpening({ alpha, width, height });
    const extra = { ...(still && { still }), ...(background && { background }) };
    if (!opening) return { found: null, ...extra };
    const { shape, ...rest } = opening;
    return { found: shape ? { ...rest, shape: await shapePicture(shape, width, height, context, canvas) } : rest, ...extra };
  } finally {
    source.close();
  }
}
