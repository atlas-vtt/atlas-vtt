import type { Rect } from '../../geometry/rect';
import type { Figure } from '../../tokens/Figures';
import type { Box } from './liftFrames';

/** A figure as it stands on its page on the screen, in the pictures it leaves the page as. */
export interface LiftPictures {
  /** Where they stand, in the window's CSS pixels: the part of the figure the view shows. */
  readonly box: Box;
  /** That part in page points. */
  readonly part: Rect;
  /** The figure within the token's circle, what of it reaches past the circle, and its soft shadow. */
  readonly token: ImageBitmap;
  readonly rest: ImageBitmap;
  readonly shadow: ImageBitmap;
}

/** Device pixels to a CSS pixel the pictures are drawn at, at most, and their longest side: more is lost in the flight. */
const MOST_RATIO = 2;
const MOST_SIDE = 1024;
/** The shadow is downscaled twice to soften its silhouette without an expensive software Gaussian `ctx.filter` stall. */
const SHADOW_TINY = 0.08;
const SHADOW_SHARE = 0.25;
/** The two parts overlap by this many CSS pixels: edges that only meet would let the page through between them. */
const OVERLAP = 0.75;

function drawn(width: number, height: number, draw: (context: OffscreenCanvasRenderingContext2D) => void): ImageBitmap {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  const context = canvas.getContext('2d');
  if (context) draw(context);
  return canvas.transferToImageBitmap();
}

interface Layout {
  readonly box: Box;
  readonly part: Rect;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly sharp: number;
}

function layoutOf({ bitmap, area }: Pick<Figure, 'bitmap' | 'area'>, rect: Rect, square: Box, view: Box, ratio: number): Layout | null {
  const scale = square.width / (rect[2] - rect[0]);
  const at = (x: number, y: number): readonly [number, number] => [square.left + (x - rect[0]) * scale, square.top + (y - rect[1]) * scale];
  const [[x0, y0], [x1, y1]] = [at(area[0], area[1]), at(area[2], area[3])];
  const [left, top] = [Math.max(x0, view.left), Math.max(y0, view.top)];
  const [width, height] = [Math.min(x1, view.left + view.width) - left, Math.min(y1, view.top + view.height) - top];
  if (width < 1 || height < 1) return null;
  // Never upscale past the figure bitmap's native pixels: saves 2x main-thread draw work with no loss in sharpness.
  const native = bitmap.width / Math.max(1, x1 - x0);
  const sharp = Math.min(ratio, MOST_RATIO, native, MOST_SIDE / Math.max(width, height));
  return {
    box: { left, top, width, height },
    part: [rect[0] + (left - square.left) / scale, rect[1] + (top - square.top) / scale, rect[0] + (left + width - square.left) / scale, rect[1] + (top + height - square.top) / scale],
    x0, y0, x1, y1, sharp,
  };
}

function makePart(
  bitmap: ImageBitmap,
  { box: { left, top, width, height }, x0, y0, x1, y1, sharp }: Layout,
  square: Box,
  kind: 'token' | 'rest' | 'shadow',
): ImageBitmap {
  const figure = (context: OffscreenCanvasRenderingContext2D, share: number): void => {
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (x0 - left) * share, (y0 - top) * share, (x1 - x0) * share, (y1 - y0) * share);
  };
  const circle = (context: OffscreenCanvasRenderingContext2D, less: number): void => {
    context.beginPath();
    context.arc((square.left + square.width / 2 - left) * sharp, (square.top + square.height / 2 - top) * sharp, Math.max(0, square.width / 2 - less) * sharp, 0, 2 * Math.PI);
  };
  if (kind === 'token') {
    return drawn(width * sharp, height * sharp, (context) => {
      circle(context, 0);
      context.clip();
      figure(context, sharp);
    });
  }
  if (kind === 'rest') {
    return drawn(width * sharp, height * sharp, (context) => {
      figure(context, sharp);
      context.globalCompositeOperation = 'destination-out';
      circle(context, OVERLAP);
      context.fill();
    });
  }
  // Two-step downscale+upscale softens the black silhouette in <1 ms instead of stalling main thread on `ctx.filter = blur(...)`.
  const tiny = new OffscreenCanvas(Math.max(1, Math.round(width * SHADOW_TINY)), Math.max(1, Math.round(height * SHADOW_TINY)));
  const tc = tiny.getContext('2d');
  if (tc) {
    figure(tc, SHADOW_TINY);
    tc.globalCompositeOperation = 'source-in';
    tc.fillStyle = '#000';
    tc.fillRect(0, 0, tiny.width, tiny.height);
  }
  return drawn(width * SHADOW_SHARE, height * SHADOW_SHARE, (context) => {
    context.imageSmoothingQuality = 'high';
    context.drawImage(tiny, 0, 0, context.canvas.width, context.canvas.height);
  });
}

const nextFrame = (win: Window | null = typeof window !== 'undefined' ? window : null): Promise<void> => new Promise((resolve) => {
  if (win && typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(() => resolve());
  else if (win) win.setTimeout(resolve, 0);
  else resolve();
});

/** Synchronous variant for tests and callers that do not yield between parts. */
export function liftPictures(source: Pick<Figure, 'bitmap' | 'area'>, rect: Rect, square: Box, view: Box, ratio: number): LiftPictures | null {
  const layout = layoutOf(source, rect, square, view, ratio);
  if (!layout) return null;
  return {
    box: layout.box,
    part: layout.part,
    token: makePart(source.bitmap, layout, square, 'token'),
    rest: makePart(source.bitmap, layout, square, 'rest'),
    shadow: makePart(source.bitmap, layout, square, 'shadow'),
  };
}

/** Splits the three lift bitmaps across animation frames so no single main-thread task exceeds a 16 ms frame budget. */
export async function prepareLiftPictures(
  source: Pick<Figure, 'bitmap' | 'area'>,
  rect: Rect,
  square: Box,
  view: Box,
  ratio: number,
  signal?: AbortSignal,
  win?: Window | null,
): Promise<LiftPictures | null> {
  const layout = layoutOf(source, rect, square, view, ratio);
  if (!layout) return null;
  const token = makePart(source.bitmap, layout, square, 'token');
  await nextFrame(win);
  if (signal?.aborted || source.bitmap.width === 0) {
    token.close();
    return null;
  }
  const rest = makePart(source.bitmap, layout, square, 'rest');
  await nextFrame(win);
  if (signal?.aborted || source.bitmap.width === 0) {
    token.close();
    rest.close();
    return null;
  }
  const shadow = makePart(source.bitmap, layout, square, 'shadow');
  return { box: layout.box, part: layout.part, token, rest, shadow };
}

export function letGo({ token, rest, shadow }: LiftPictures): void {
  for (const picture of [token, rest, shadow]) picture.close();
}
