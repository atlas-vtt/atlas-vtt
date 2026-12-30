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
const MOST_SIDE = 1400;
/** The shadow is drawn this much smaller, as it is soft, and blurred by this many of its own pixels. */
const SHADOW_SHARE = 0.25;
const SHADOW_BLUR = 5;
/** The two parts overlap by this many CSS pixels: edges that only meet would let the page through between them. */
const OVERLAP = 0.75;

function drawn(width: number, height: number, draw: (context: OffscreenCanvasRenderingContext2D) => void): ImageBitmap {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  const context = canvas.getContext('2d');
  if (context) draw(context);
  return canvas.transferToImageBitmap();
}

/** `square` is where the token's square stands in the window, `view` the pages' room there; `null` where the view shows nothing of the figure. */
export function liftPictures({ bitmap, area }: Pick<Figure, 'bitmap' | 'area'>, rect: Rect, square: Box, view: Box, ratio: number): LiftPictures | null {
  const scale = square.width / (rect[2] - rect[0]);
  const at = (x: number, y: number): readonly [number, number] => [square.left + (x - rect[0]) * scale, square.top + (y - rect[1]) * scale];
  const [[x0, y0], [x1, y1]] = [at(area[0], area[1]), at(area[2], area[3])];
  const [left, top] = [Math.max(x0, view.left), Math.max(y0, view.top)];
  const [width, height] = [Math.min(x1, view.left + view.width) - left, Math.min(y1, view.top + view.height) - top];
  if (width < 1 || height < 1) return null;
  const sharp = Math.min(ratio, MOST_RATIO, MOST_SIDE / Math.max(width, height));
  const figure = (context: OffscreenCanvasRenderingContext2D, share: number): void => {
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (x0 - left) * share, (y0 - top) * share, (x1 - x0) * share, (y1 - y0) * share);
  };
  const circle = (context: OffscreenCanvasRenderingContext2D, less: number): void => {
    context.beginPath();
    context.arc((square.left + square.width / 2 - left) * sharp, (square.top + square.height / 2 - top) * sharp, Math.max(0, square.width / 2 - less) * sharp, 0, 2 * Math.PI);
  };
  return {
    box: { left, top, width, height },
    part: [rect[0] + (left - square.left) / scale, rect[1] + (top - square.top) / scale, rect[0] + (left + width - square.left) / scale, rect[1] + (top + height - square.top) / scale],
    token: drawn(width * sharp, height * sharp, (context) => {
      circle(context, 0);
      context.clip();
      figure(context, sharp);
    }),
    rest: drawn(width * sharp, height * sharp, (context) => {
      figure(context, sharp);
      context.globalCompositeOperation = 'destination-out';
      circle(context, OVERLAP);
      context.fill();
    }),
    shadow: drawn(width * SHADOW_SHARE, height * SHADOW_SHARE, (context) => {
      context.filter = `blur(${SHADOW_BLUR}px)`;
      figure(context, SHADOW_SHARE);
      context.filter = 'none';
      context.globalCompositeOperation = 'source-in';
      context.fillStyle = '#000';
      context.fillRect(0, 0, width, height);
    }),
  };
}

export function letGo({ token, rest, shadow }: LiftPictures): void {
  for (const picture of [token, rest, shadow]) picture.close();
}
