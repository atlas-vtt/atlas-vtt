import { rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { PageBitmap } from '../../worker/protocol';
import type { Crop } from './bookDraft';

/**
 * A printed statblock as one picture for its note: its parts under each other in reading order, sharp enough to read
 * enlarged, and small enough to keep a book of them in a vault.
 */

/** Pixels per point: print at 200 dpi; a wide part is drawn smaller. */
const SCALE = 200 / 72;
const MOST_WIDE = 1400;
/** Pixels between two parts. */
const GAP = 12;
const QUALITY = 0.82;

export async function printPicture(draw: (page: number, rect: Rect, scale: number) => Promise<PageBitmap>, parts: readonly Crop[]): Promise<ArrayBuffer> {
  const widest = Math.max(1, ...parts.map((part) => rectWidth(part.rect)));
  const scale = Math.min(SCALE, MOST_WIDE / widest);
  const height = parts.reduce((sum, part) => sum + Math.ceil(rectHeight(part.rect) * scale), GAP * Math.max(0, parts.length - 1));
  const canvas = new OffscreenCanvas(Math.ceil(widest * scale), Math.max(1, height));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No drawing surface for the picture.');
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  let top = 0;
  for (const part of parts) {
    const drawn = await draw(part.page, part.rect, scale);
    if (drawn.bitmap) context.drawImage(drawn.bitmap, 0, top);
    else if (drawn.rgba) context.putImageData(new ImageData(new Uint8ClampedArray(drawn.rgba), drawn.width, drawn.height), 0, top);
    drawn.bitmap?.close();
    top += Math.ceil(rectHeight(part.rect) * scale) + GAP;
  }
  return (await canvas.convertToBlob({ type: 'image/webp', quality: QUALITY })).arrayBuffer();
}
