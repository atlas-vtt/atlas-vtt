import type { Rect } from '../../geometry/rect';
import type { Figure } from '../../tokens/Figures';
import type { Box } from './liftFrames';

/** A figure as it stands on its page on the screen, in the pictures it leaves the page as. */
export interface LiftPictures {
  /** Where they stand, in the window's CSS pixels: the whole figure, past the view too. */
  readonly box: Box;
  /** The figure within the token's circle, and what of it reaches past the circle. */
  readonly token: ImageBitmap;
  readonly rest: ImageBitmap;
  /** What of both the view cuts off, which comes up as the figure lifts; `null` for a figure seen whole. */
  readonly hidden: { readonly token: ImageBitmap; readonly rest: ImageBitmap } | null;
  /** Its shadow close under it, and the soft one it throws from higher up. */
  readonly contact: ImageBitmap;
  readonly shadow: ImageBitmap;
  /** The light on its edge, all around it, and a little on the figure. It and the shadows stand `ROOM` past the box on each side. */
  readonly light: ImageBitmap;
}

/** Device pixels to a CSS pixel the pictures are drawn at, at most, and their longest side: more is lost in the flight. */
const MOST_RATIO = 2;
const MOST_SIDE = 1024;
/** The shadows are drawn this much smaller, as they are soft. */
const SHADOW_SHARE = 0.25;
/** What is soft is drawn very small and then larger again, in a millisecond: a canvas's own blur holds the page up for dozens. The sizes, in pixels to a CSS pixel. */
const CONTACT_TINY = 0.16;
const SHADOW_TINY = 0.06;
const GLOW_TINY = 0.14;
/** Two parts that meet overlap by this many CSS pixels: edges that only meet would let the page through between them. */
const OVERLAP = 0.75;
/** The edge's light: a line this wide, in CSS pixels, in a glow. Both are the figure's shape drawn larger, less the shape, so they are as wide everywhere and one where two edges meet. */
const LINE = 1.6;
const LIGHT = 'oklch(0.985 0.045 92)';
/** How much of that light lies on the figure itself. */
const SHINE = 0.2;
/** A figure is followed so far around its square and no farther: where that cuts it, it fades out over this share of the way, and the light on its edge sooner. */
const FADES = 0.12;
const LIGHT_FADES = 0.24;
/** Room around the shadows and the light, in CSS pixels, for what of them reaches past the figure's own box. */
export const ROOM = 48;

type Pen = OffscreenCanvasRenderingContext2D;

function drawn(width: number, height: number, draw: (pen: Pen) => void): ImageBitmap {
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  const pen = canvas.getContext('2d');
  if (pen) draw(pen);
  return canvas.transferToImageBitmap();
}

/** The figure in one colour. */
function silhouette(figure: ImageBitmap, share: number, colour: string): ImageBitmap {
  return drawn(figure.width * share, figure.height * share, (pen) => {
    const { width, height } = pen.canvas;
    pen.drawImage(figure, 0, 0, width, height);
    pen.globalCompositeOperation = 'source-in';
    pen.fillStyle = colour;
    pen.fillRect(0, 0, width, height);
  });
}

/** Takes away what of the figure the end of the followed area cuts straight, but where that is the page's own end. */
interface Cut {
  readonly left: boolean;
  readonly top: boolean;
  readonly right: boolean;
  readonly bottom: boolean;
}

function fadeCuts(pen: Pen, cut: Cut, share: number, room = 0): void {
  const { width, height } = pen.canvas;
  const [across, down] = [room + (width - 2 * room) * share, room + (height - 2 * room) * share];
  pen.globalCompositeOperation = 'destination-out';
  const fade = (x0: number, y0: number, x1: number, y1: number): void => {
    const gradient = pen.createLinearGradient(x0, y0, x1, y1);
    gradient.addColorStop(0, 'rgb(0 0 0 / 1)');
    gradient.addColorStop(1, 'rgb(0 0 0 / 0)');
    pen.fillStyle = gradient;
    pen.fillRect(0, 0, width, height);
  };
  if (cut.left) fade(room, 0, across, 0);
  if (cut.right) fade(width - room, 0, width - across, 0);
  if (cut.top) fade(0, room, 0, down);
  if (cut.bottom) fade(0, height - room, 0, height - down);
  pen.globalCompositeOperation = 'source-over';
}

/** `picture` with `room` CSS pixels around it, softened: drawn at `tiny` pixels to one of the CSS's, then at `sharp`. */
function soft(pen: Pen, picture: ImageBitmap, box: Box, tiny: number, room: number, times: number): void {
  const small = drawn((box.width + 2 * room) * tiny, (box.height + 2 * room) * tiny, (little) => {
    little.imageSmoothingQuality = 'high';
    little.drawImage(picture, room * tiny, room * tiny, box.width * tiny, box.height * tiny);
  });
  pen.imageSmoothingQuality = 'high';
  for (let time = 0; time < times; time++) pen.drawImage(small, 0, 0, pen.canvas.width, pen.canvas.height);
  small.close();
}

/**
 * The light on the edge of `lit`, the figure's shape filled with it: of its outline, not of the figure's own clearness,
 * as what a painted scene leaves of its ground, hardly seen on the figure, would be a bright cloud drawn many times.
 * `seen`: the part of the figure's box the view shows, past which the light would lie over the bars and the list.
 */
function edgeLight(lit: ImageBitmap, box: Box, sharp: number, cut: Cut, seen: DOMRectInit | null): ImageBitmap {
  const room = ROOM * sharp;
  const light = drawn(lit.width + 2 * room, lit.height + 2 * room, (pen) => {
    soft(pen, lit, box, GLOW_TINY, ROOM, 2);
    for (let step = 0; step < 12; step++) {
      const angle = (step / 12) * 2 * Math.PI;
      pen.drawImage(lit, room + Math.cos(angle) * LINE * sharp, room + Math.sin(angle) * LINE * sharp);
    }
    pen.globalCompositeOperation = 'destination-out';
    pen.drawImage(lit, room, room);
    pen.globalCompositeOperation = 'source-over';
    pen.globalAlpha = SHINE;
    pen.drawImage(lit, room, room);
    pen.globalAlpha = 1;
    fadeCuts(pen, cut, LIGHT_FADES, room);
    if (!seen) return;
    pen.globalCompositeOperation = 'destination-in';
    pen.fillRect(room + (seen.x ?? 0) * sharp, room + (seen.y ?? 0) * sharp, (seen.width ?? 0) * sharp, (seen.height ?? 0) * sharp);
  });
  lit.close();
  return light;
}

export interface LiftSource {
  readonly figure: Pick<Figure, 'bitmap' | 'area' | 'outline'>;
  readonly rect: Rect;
  readonly page: { readonly width: number; readonly height: number };
  /** Where the token's square stands in the window, and the pages' room there. */
  readonly square: Box;
  readonly view: Box;
  readonly ratio: number;
}

/**
 * The pictures, made between frames (`pause`), so nothing the page does meanwhile waits for them; `null` where the view
 * shows nothing of the figure, or nobody waits for them any more.
 */
export async function liftPictures({ figure: { bitmap, area, outline }, rect, page, square, view, ratio }: LiftSource, pause: () => Promise<void>, signal: AbortSignal): Promise<LiftPictures | null> {
  const scale = square.width / (rect[2] - rect[0]);
  const box: Box = { left: square.left + (area[0] - rect[0]) * scale, top: square.top + (area[1] - rect[1]) * scale, width: (area[2] - area[0]) * scale, height: (area[3] - area[1]) * scale };
  const seen = { left: Math.max(0, view.left - box.left), top: Math.max(0, view.top - box.top), right: Math.min(box.width, view.left + view.width - box.left), bottom: Math.min(box.height, view.top + view.height - box.top) };
  if (seen.right - seen.left < 1 || seen.bottom - seen.top < 1) return null;
  // Never finer than the figure is: that would only be work.
  const sharp = Math.min(ratio, MOST_RATIO, bitmap.width / box.width, MOST_SIDE / Math.max(box.width, box.height));
  const [width, height] = [box.width * sharp, box.height * sharp];
  const cut: Cut = { left: area[0] > 0, top: area[1] > 0, right: area[2] < page.width, bottom: area[3] < page.height };
  const figure = drawn(width, height, (pen) => {
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(bitmap, 0, 0, pen.canvas.width, pen.canvas.height);
    fadeCuts(pen, cut, FADES);
  });
  const shape = (): ImageBitmap => drawn(width, height, (pen) => {
    pen.save();
    pen.scale(scale * sharp, scale * sharp);
    pen.translate(-area[0], -area[1]);
    pen.fillStyle = LIGHT;
    pen.fill(new Path2D(outline()), 'evenodd');
    pen.restore();
    fadeCuts(pen, cut, FADES);
  });
  const circle = (pen: Pen, less: number): void => {
    pen.beginPath();
    pen.arc((square.left + square.width / 2 - box.left) * sharp, (square.top + square.height / 2 - box.top) * sharp, Math.max(0, square.width / 2 - less) * sharp, 0, 2 * Math.PI);
  };
  /** The part of the figure in the circle or past it, and in the view or past it. */
  const part = (inCircle: boolean, inView: boolean | null): ImageBitmap => drawn(width, height, (pen) => {
    pen.drawImage(figure, 0, 0);
    const keep = (within: boolean, shape: (less: number) => void): void => {
      pen.globalCompositeOperation = within ? 'destination-in' : 'destination-out';
      shape(within ? 0 : OVERLAP);
      pen.fill();
    };
    keep(inCircle, (less) => circle(pen, less));
    if (inView !== null) keep(inView, (less) => {
      pen.beginPath();
      pen.rect((seen.left + less) * sharp, (seen.top + less) * sharp, (seen.right - seen.left - 2 * less) * sharp, (seen.bottom - seen.top - 2 * less) * sharp);
    });
  });
  const whole = seen.left === 0 && seen.top === 0 && seen.right === box.width && seen.bottom === box.height;
  const room = ROOM * SHADOW_SHARE;
  const dark = (tiny: number): ImageBitmap => {
    const shade = silhouette(figure, SHADOW_SHARE / sharp, '#000');
    const softened = drawn(shade.width + 2 * room, shade.height + 2 * room, (pen) => soft(pen, shade, box, tiny, ROOM, 1));
    shade.close();
    return softened;
  };
  const made: ImageBitmap[] = [];
  const steps: (() => ImageBitmap)[] = [
    () => part(true, whole ? null : true),
    () => part(false, whole ? null : true),
    () => edgeLight(shape(), box, sharp, cut, whole ? null : { x: seen.left, y: seen.top, width: seen.right - seen.left, height: seen.bottom - seen.top }),
    () => dark(CONTACT_TINY),
    () => dark(SHADOW_TINY),
    ...(whole ? [] : [() => part(true, false), () => part(false, false)]),
  ];
  // Two to a frame: each is a few canvas calls.
  for (const [at, step] of steps.entries()) {
    if (at > 0 && at % 2 === 0) await pause();
    if (signal.aborted) break;
    made.push(step());
  }
  figure.close();
  const [token, rest, light, contact, shadow, hiddenToken, hiddenRest] = made;
  if (!token || !rest || !light || !contact || !shadow || signal.aborted) {
    for (const picture of made) picture.close();
    return null;
  }
  return { box, token, rest, light, contact, shadow, hidden: hiddenToken && hiddenRest ? { token: hiddenToken, rest: hiddenRest } : null };
}

export function letGo({ token, rest, hidden, contact, shadow, light }: LiftPictures): void {
  for (const picture of [token, rest, hidden?.token, hidden?.rest, contact, shadow, light]) picture?.close();
}
