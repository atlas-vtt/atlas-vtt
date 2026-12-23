import type { Rect } from '../geometry/rect';
import type { PagePoint } from './spreads';

/**
 * A box on a page moved by its middle or resized by a corner while the opposite corner stays: on its page, at least
 * `LEAST_SIDE` points on a side, and square where it is one (a statblock's art, a token). Pure.
 */

/** A square or box less than this many points on a side is a click, not a drag. */
export const LEAST_SIDE = 12;

/** Where a box is held: its middle moves it, a corner resizes it. */
export type BoxGrip = 'move' | 'nw' | 'ne' | 'sw' | 'se';

/** A box kept square, or one of any shape. */
export type BoxShape = 'square' | 'free';

export const CORNERS: readonly Exclude<BoxGrip, 'move'>[] = ['nw', 'ne', 'sw', 'se'];

interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** Which way each corner points: −1 towards the page's left or top, +1 towards its right or bottom. */
const DIRECTION: Readonly<Record<Exclude<BoxGrip, 'move'>, readonly [number, number]>> = {
  nw: [-1, -1],
  ne: [1, -1],
  sw: [-1, 1],
  se: [1, 1],
};

const clamp = (value: number, least: number, most: number): number => Math.min(Math.max(value, least), most);

export function sameRect(a: Rect, b: Rect): boolean {
  return a.every((value, index) => value === b[index]);
}

/** `rect` after the pointer held at `grip` went from `from` to `to`. */
export function editBox(rect: Rect, grip: BoxGrip, from: PagePoint, to: PagePoint, page: PageSize, shape: BoxShape = 'square'): Rect {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const width = rect[2] - rect[0];
  const height = rect[3] - rect[1];
  if (grip === 'move') {
    const x0 = clamp(rect[0] + dx, 0, Math.max(0, page.width - width));
    const y0 = clamp(rect[1] + dy, 0, Math.max(0, page.height - height));
    return [x0, y0, x0 + width, y0 + height];
  }
  const [right, down] = DIRECTION[grip];
  // The corner held moves; the one across from it stays.
  const anchorX = right > 0 ? rect[0] : rect[2];
  const anchorY = down > 0 ? rect[1] : rect[3];
  const cornerX = (right > 0 ? rect[2] : rect[0]) + dx;
  const cornerY = (down > 0 ? rect[3] : rect[1]) + dy;
  const roomX = right > 0 ? page.width - anchorX : anchorX;
  const roomY = down > 0 ? page.height - anchorY : anchorY;
  const grown = (wanted: number, room: number): number => Math.min(Math.max(wanted, LEAST_SIDE), room);
  const across = shape === 'square' ? grown(Math.max(right * (cornerX - anchorX), down * (cornerY - anchorY)), Math.min(roomX, roomY)) : grown(right * (cornerX - anchorX), roomX);
  const along = shape === 'square' ? across : grown(down * (cornerY - anchorY), roomY);
  const x0 = right > 0 ? anchorX : anchorX - across;
  const y0 = down > 0 ? anchorY : anchorY - along;
  return [x0, y0, x0 + across, y0 + along];
}
