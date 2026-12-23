import { dropIslands, strayIslands } from './alphaIslands';
import { alphaBox, cropHolds, subjectPlacement, type PixelBox } from './artSubject';
import type { FramePlacement, ImageLayout } from './imageJob';
import { fitWithin, type Size } from './imageLayout';
import { borderPaper, hasOwnAlpha, keyOutPaper } from './paperKey';

/**
 * Runs inside an image worker: the art a frame shows, cut out of its paper
 * where the frame asks for that and the art was printed on plain paper, and the
 * crop the frame takes. Nothing here may touch the DOM or Obsidian.
 */

/** Longer side of the copy the art is judged on: its alpha, its border and where its subject is. */
const ANALYSIS_SIDE = 512;
/** Longer side the art is keyed at: a token is at most 1,024 pixels, so more only costs memory. */
const KEY_SIDE = 4096;

type Drawable = ImageBitmap | OffscreenCanvas;

export interface FrameArt {
  /** What the frame draws: the decoded art, or a keyed copy of it. */
  art: Drawable;
  /** The paper the art was cut out of; null where it was not. */
  paper: number | null;
  placement: FramePlacement;
  /** The cut-out subject's box in the art's pixels, stray scraps left out; null for art that is no cut-out. */
  subject: PixelBox | null;
  /** The art has transparency of its own; false where it was not looked at (neither `keyPaper` nor `holdSubject`). */
  ownAlpha: boolean;
}

/** Stray scraps found on the analysis copy, `width` × `height`. */
interface Strays {
  cells: Uint8Array;
  width: number;
  height: number;
}

function pixelsOf(source: Drawable, size: Size): { canvas: OffscreenCanvas; data: ImageData } {
  const canvas = new OffscreenCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not create a drawing surface for the image.');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, size.width, size.height);
  return { canvas, data: ctx.getImageData(0, 0, size.width, size.height) };
}

/** The art at up to `KEY_SIDE` pixels, cut out of `paper` where given and without its stray scraps. */
function cutOutCopy(source: ImageBitmap, paper: number | null, strays: Strays | null): OffscreenCanvas {
  const { canvas, data } = pixelsOf(source, fitWithin(source, KEY_SIDE, KEY_SIDE));
  if (paper !== null) keyOutPaper(data.data, data.width, data.height, paper);
  if (strays) dropIslands(data.data, data.width, data.height, strays.cells, strays.width, strays.height);
  canvas.getContext('2d')?.putImageData(data, 0, 0);
  return canvas;
}

/**
 * The art and crop of a frame. Opaque art on a plain border is keyed out
 * (`keyPaper`). Cut-out art (keyed, or with alpha of its own) loses its stray
 * scraps (`alphaIslands.ts`) on every backdrop and reports its subject's box;
 * a crop that would cut it is replaced by one that holds it (`holdSubject`).
 * Art without a subject of its own (an opaque painting) keeps its crop.
 */
export function frameArt(source: ImageBitmap, layout: Extract<ImageLayout, { kind: 'frame' }>): FrameArt {
  if (!layout.keyPaper && !layout.holdSubject) return { art: source, paper: null, placement: layout.placement, subject: null, ownAlpha: false };
  const analysis = pixelsOf(source, fitWithin(source, ANALYSIS_SIDE, ANALYSIS_SIDE)).data;
  const { data, width, height } = analysis;
  const ownAlpha = hasOwnAlpha(data);
  const paper = layout.keyPaper && !ownAlpha ? borderPaper(data, width, height) : null;
  if (paper !== null) keyOutPaper(data, width, height, paper);
  if (paper === null && !ownAlpha) return { art: source, paper, placement: layout.placement, subject: null, ownAlpha };
  const cells = strayIslands(data, width, height);
  if (cells) dropIslands(data, width, height, cells, width, height);
  const box = alphaBox(data, width, height);
  // Keying that leaves nothing (a picture all of one colour) found no paper: the picture is all there is.
  if (!box) return { art: source, paper: null, placement: layout.placement, subject: null, ownAlpha };
  const art = paper === null && !cells ? source : cutOutCopy(source, paper, cells && { cells, width, height });
  const scaleX = source.width / width;
  const scaleY = source.height / height;
  const subject = { left: box.left * scaleX, top: box.top * scaleY, right: box.right * scaleX, bottom: box.bottom * scaleY };
  const holds = !layout.holdSubject || cropHolds(layout.placement, source, subject);
  return { art, paper, placement: holds ? layout.placement : subjectPlacement(source, subject), subject, ownAlpha };
}
