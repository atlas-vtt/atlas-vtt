import type { Mask } from '../cutOut/cutOut';
import { unionRect, type Rect } from '../geometry/rect';
import { INSIDE, outlineBounds, outlinePath } from './figureOutline';

/**
 * The way from one outline to another as outlines: each point of a small picture of both knows how far it is from the
 * edge of either, and what lies between the two distances is the edge on its way. Parts grow out of parts, whatever
 * their number, and nothing need be told which point of the one belongs to which of the other.
 */
export interface OutlineMorph {
  /** How much of all they cover the two share, 0 to 1. */
  readonly shared: number;
  /** The outline `share` of the way, 0 to 1, in the measures of the two. */
  readonly at: (share: number) => string;
}

/** The longer side of the small picture. */
const SIDE = 144;
/** Clear pixels around both. */
const ROOM = 3;
/** Of a pixel's 255 steps, how many one pixel of distance is: enough of them for a line between the pixels. */
const STEEP = 32;

/** The way from the outline `from` to `to`; `null` where either is none, or nothing can be drawn. */
export function outlineMorph(from: string, to: string): OutlineMorph | null {
  const [a, b] = [outlineBounds(from), outlineBounds(to)];
  if (!a || !b) return null;
  const box = unionRect(a, b);
  const scale = (SIDE - 2 * ROOM) / Math.max(box[2] - box[0], box[3] - box[1], 1e-3);
  const [width, height] = [Math.ceil((box[2] - box[0]) * scale) + 2 * ROOM, Math.ceil((box[3] - box[1]) * scale) + 2 * ROOM];
  const area: Rect = [box[0] - ROOM / scale, box[1] - ROOM / scale, box[0] - ROOM / scale + width / scale, box[1] - ROOM / scale + height / scale];
  const pen = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!pen) return null;
  const filled = (outline: string): Uint8Array => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.setTransform(scale, 0, 0, scale, -area[0] * scale, -area[1] * scale);
    pen.fill(new Path2D(outline), 'evenodd');
    const { data } = pen.getImageData(0, 0, width, height);
    return Uint8Array.from({ length: width * height }, (_, at) => data[at * 4 + 3]!);
  };
  const [first, last] = [filled(from), filled(to)];
  const [away, left] = [first, last].map((data) => edgeDistances({ width, height, data })) as [Float32Array, Float32Array];
  const mask = { width, height, data: new Uint8Array(width * height) };
  return {
    shared: sharedShare(first, last),
    at: (share) => {
      for (let at = 0; at < mask.data.length; at++) mask.data[at] = Math.max(0, Math.min(255, INSIDE - (away[at]! + (left[at]! - away[at]!) * share) * STEEP));
      return outlinePath(mask, area);
    },
  };
}

function sharedShare(a: Uint8Array, b: Uint8Array): number {
  let [both, all] = [0, 0];
  for (let at = 0; at < a.length; at++) {
    const [inA, inB] = [a[at]! > 127, b[at]! > 127];
    if (inA && inB) both++;
    if (inA || inB) all++;
  }
  return all === 0 ? 1 : both / all;
}

const FAR = 1e6;

/** How far each pixel is from the figure's edge, in pixels: less than 0 inside. */
export function edgeDistances({ width, height, data }: Mask): Float32Array {
  const inside = new Float32Array(data.length);
  const outside = new Float32Array(data.length);
  data.forEach((value, at) => {
    // A pixel the edge runs through is as far from it as it is filled.
    const share = value / 255;
    outside[at] = share === 0 ? FAR : Math.max(0, 0.5 - share) ** 2;
    inside[at] = share === 1 ? FAR : Math.max(0, share - 0.5) ** 2;
  });
  for (const squares of [inside, outside]) spread(squares, width, height);
  return outside.map((square, at) => Math.sqrt(square) - Math.sqrt(inside[at]!));
}

/** Each square of a distance to the least there is by way of any other pixel, along the columns and then the rows. */
function spread(squares: Float32Array, width: number, height: number): void {
  const longest = Math.max(width, height);
  const line = new Float32Array(longest);
  const [lowest, bounds] = [new Int32Array(longest), new Float32Array(longest + 1)];
  const along = (start: number, step: number, count: number): void => {
    for (let at = 0; at < count; at++) line[at] = squares[start + at * step]!;
    let top = 0;
    lowest[0] = 0;
    bounds[0] = -Infinity;
    bounds[1] = Infinity;
    // The lower edge of the parabolas that stand on the line's values (Felzenszwalb and Huttenlocher).
    for (let at = 1; at < count; at++) {
      let meets = 0;
      for (;; top--) {
        const other = lowest[top]!;
        meets = (line[at]! + at * at - line[other]! - other * other) / (2 * (at - other));
        if (meets > bounds[top]!) break;
      }
      top++;
      lowest[top] = at;
      bounds[top] = meets;
      bounds[top + 1] = Infinity;
    }
    for (let at = 0, part = 0; at < count; at++) {
      while (bounds[part + 1]! < at) part++;
      const from = lowest[part]!;
      squares[start + at * step] = (at - from) ** 2 + line[from]!;
    }
  };
  for (let x = 0; x < width; x++) along(x, width, height);
  for (let y = 0; y < height; y++) along(y * width, 1, width);
}
