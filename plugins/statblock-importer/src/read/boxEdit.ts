import type { Rect } from '../geometry/rect';
import type { PagePoint } from './spreads';

/**
 * A box on a page moved by its middle, or resized by a corner or an edge while the ones across stay: on its page, at least
 * `LEAST_SIDE` points on a side, and square where it is one (a statblock's art, a token). Pure.
 */

/** A square or box less than this many points on a side is a click, not a drag. */
export const LEAST_SIDE = 12;

type Corner = 'nw' | 'ne' | 'sw' | 'se';
type Edge = 'n' | 'e' | 's' | 'w';

/** Where a box is held: its middle moves it, a corner or an edge resizes it. A square has no edges to hold. */
export type BoxGrip = 'move' | Corner | Edge;

/** A box kept square, or one of any shape. */
export type BoxShape = 'square' | 'free';

export const CORNERS: readonly Corner[] = ['nw', 'ne', 'sw', 'se'];
export const EDGES: readonly Edge[] = ['n', 'e', 's', 'w'];

interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** Which way each corner and edge points: −1 towards the page's left or top, +1 towards its right or bottom, 0 where that side stays. */
const DIRECTION: Readonly<Record<Corner | Edge, readonly [number, number]>> = {
  n: [0, -1],
  e: [1, 0],
  s: [0, 1],
  w: [-1, 0],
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
  if (right === 0) return down > 0 ? [rect[0], anchorY, rect[2], anchorY + grown(cornerY - anchorY, roomY)] : [rect[0], anchorY - grown(anchorY - cornerY, roomY), rect[2], anchorY];
  if (down === 0) return right > 0 ? [anchorX, rect[1], anchorX + grown(cornerX - anchorX, roomX), rect[3]] : [anchorX - grown(anchorX - cornerX, roomX), rect[1], anchorX, rect[3]];
  const across = shape === 'square' ? grown(Math.max(right * (cornerX - anchorX), down * (cornerY - anchorY)), Math.min(roomX, roomY)) : grown(right * (cornerX - anchorX), roomX);
  const along = shape === 'square' ? across : grown(down * (cornerY - anchorY), roomY);
  const x0 = right > 0 ? anchorX : anchorX - across;
  const y0 = down > 0 ? anchorY : anchorY - along;
  return [x0, y0, x0 + across, y0 + along];
}
