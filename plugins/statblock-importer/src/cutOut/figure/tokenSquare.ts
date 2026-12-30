import type { Rect } from '../../geometry/rect';
import type { Mask } from '../cutOut';

/**
 * The square a GM would draw around a figure for its token. One about as wide as high is taken whole, with a little air.
 * A long one would be small in its ring: of a standing one the square holds the head and as much below it as leaves the
 * rest within the token's reach, and of a stretched one its middle.
 */

/** A figure up to this many times as long as it is broad is taken whole. */
const WHOLE = 1.3;
/** From here on no more of it is left out. */
const LONG = 1.9;
/** The square's side by the figure's length, whole and long. A figure is followed 0.6 of a side past the square: all of a long one stays on its token. */
const SIDE_WHOLE = 1.08;
const SIDE_LONG = 0.72;
/** Air over the head of a figure that is not taken whole, by the square's side. */
const OVER_HEAD = 0.05;
/** What sticks out of a figure with less than this of its mass, a spear's tip or the end of a tail, does not count for its size. */
const STRAY = 0.012;

/** In the mask's pixels; `null` for an empty mask. The square lies within `limits`, where it fits. */
export function tokenSquare(mask: Mask, limits: Rect): Rect | null {
  const { width, height, data } = mask;
  const columns = new Float64Array(width);
  const rows = new Float64Array(height);
  for (let y = 0, at = 0; y < height; y++) for (let x = 0; x < width; x++, at++) if ((data[at] ?? 0) > 127) {
    columns[x] = (columns[x] ?? 0) + 1;
    rows[y] = (rows[y] ?? 0) + 1;
  }
  const across = core(columns);
  const down = core(rows);
  if (!across || !down) return null;
  const [wide, high] = [across[1] - across[0], down[1] - down[0]];
  const long = Math.max(wide, high);
  const stretch = Math.min(1, Math.max(0, (long / Math.min(wide, high) - WHOLE) / (LONG - WHOLE)));
  const side = Math.min(long * (SIDE_WHOLE + (SIDE_LONG - SIDE_WHOLE) * stretch), limits[2] - limits[0], limits[3] - limits[1]);
  const upright = high > wide && side < high;
  const top = upright ? down[0] - side * OVER_HEAD : (down[0] + down[1] - side) / 2;
  // A standing one is centred on what of it the square holds, not on a foot or a cloak below; a whole one half on its mass,
  // as a whip or a trail of magic to one side is not where one looks.
  const mass = centre(mask, across, upright ? [Math.max(0, Math.floor(top)), Math.min(height, Math.ceil(top + side))] : down);
  const middle = side < long ? mass : (mass + (across[0] + across[1]) / 2) / 2;
  return heldWithin([middle - side / 2, top, middle + side / 2, top + side], limits);
}

type Stretch = readonly [from: number, to: number];

/** Where the counts lie, but for the stray ones at both ends. */
function core(counts: Float64Array): Stretch | null {
  const all = counts.reduce((sum, count) => sum + count, 0);
  if (all === 0) return null;
  let [from, to] = [0, counts.length];
  for (let sum = counts[from] ?? 0; sum < all * STRAY; sum += counts[from] ?? 0) from++;
  for (let sum = counts[to - 1] ?? 0; sum < all * STRAY; sum += counts[to - 1] ?? 0) to--;
  return [from, to];
}

function centre({ width, data }: Mask, [left, right]: Stretch, [top, bottom]: Stretch): number {
  let [sum, count] = [0, 0];
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) if ((data[y * width + x] ?? 0) > 127) {
    sum += x + 0.5;
    count++;
  }
  return count ? sum / count : (left + right) / 2;
}

function heldWithin([x0, y0, x1, y1]: Rect, limits: Rect): Rect {
  const shift = (from: number, to: number, least: number, most: number): number => Math.max(least - from, Math.min(0, most - to));
  const [dx, dy] = [shift(x0, x1, limits[0], limits[2]), shift(y0, y1, limits[1], limits[3])];
  return [x0 + dx, y0 + dy, x1 + dx, y1 + dy];
}
