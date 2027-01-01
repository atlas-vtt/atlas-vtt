import type { OverArc } from '../tokenLooks/overArc';
import { isFullTurn, toward } from '../tokenLooks/overArc';
import type { ShownArt } from '../tokenLooks/shownLook';

/** How far something reaches from the token's middle, to either side and up or down, in token diameters. */
export interface Reach {
  readonly x: number;
  readonly y: number;
}

interface Proportions {
  readonly width: number;
  readonly height: number;
}

/** The art's box from the token's middle, in token diameters: its longer side is `scale`. */
function boxOf({ scale, x, y }: ShownArt, { width, height }: Proportions): { left: number; right: number; top: number; bottom: number } {
  const longest = Math.max(width, height) || 1;
  const [halfX, halfY] = [(scale * width) / longest / 2, (scale * height) / longest / 2];
  return { left: x - halfX, right: x + halfX, top: y - halfY, bottom: y + halfY };
}

/** How far the whole art reaches. */
export function artReach(art: ShownArt, size: Proportions): Reach {
  const { left, right, top, bottom } = boxOf(art, size);
  return { x: Math.max(-left, right), y: Math.max(-top, bottom) };
}

const STEP = 3;

/** How far the art reaches where it comes over the ring: only there can anything be left to erase. */
export function overReach(art: ShownArt, size: Proportions, arc: OverArc): Reach {
  if (isFullTurn(arc)) return artReach(art, size);
  const box = boxOf(art, size);
  const reach = { x: 0, y: 0 };
  const steps = Math.ceil(arc.width / STEP);
  for (let step = 0; step <= steps; step++) {
    const [dx, dy] = toward(arc.at - arc.width / 2 + (arc.width * step) / steps);
    // Where the ray from the middle leaves the art: past the last of the edges it crosses with the art still ahead.
    const [inX, outX] = dx === 0 ? [-Infinity, Infinity] : [box.left / dx, box.right / dx].sort((a, b) => a - b) as [number, number];
    const [inY, outY] = dy === 0 ? [-Infinity, Infinity] : [box.top / dy, box.bottom / dy].sort((a, b) => a - b) as [number, number];
    const out = Math.min(outX, outY);
    if (out <= 0 || Math.max(inX, inY) > out) continue;
    reach.x = Math.max(reach.x, Math.abs(dx * out));
    reach.y = Math.max(reach.y, Math.abs(dy * out));
  }
  return reach;
}
