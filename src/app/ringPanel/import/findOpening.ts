import type { RingOpening } from '../../tokenLooks/lookTypes';
import { clamp } from '../../utils/math';

/** A picture's transparency: one alpha value per pixel, row by row. */
export interface AlphaPicture {
  readonly alpha: Uint8Array | Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** What the transparency of a ring's picture says about it, in the units of `Ring`. */
export interface FoundOpening {
  readonly opening: RingOpening;
  /** Height by width; absent for a square picture. */
  readonly aspect?: number;
  /** Width in token diameters that puts the band on the square's edge; at most `MAX_FIRST_SPAN`. */
  readonly span: number;
  /** Where an opening that is clearly no circle shows the art: one alpha per pixel, opaque inside it. */
  readonly shape?: Uint8Array;
}

/** A first guess never makes a ring wider than this many squares: wings past it are rare and the GM can widen it. */
export const MAX_FIRST_SPAN = 1.6;
const MIN_SPAN = 0.5;
/** Alpha from which a pixel is the ring's. */
const SOLID = 128;
/** An opening smaller than this share of the picture is a gap in the art, not where a token goes. */
const MIN_HOLE_SHARE = 0.01;
/** How far art reaches under the band of an own ring, by its opening's radius (`lookLayout.ts`). */
const UNDER_BAND = 1.04;
/** Edge points this far inside the fitted circle, by its radius, are spikes or a skull reaching into the opening, which the ring covers. */
const NOTCH = 0.03;
/** A hole is no circle where more of it than this lies beyond the art's disc (a gap behind the ring), or the disc reaches out of the frame. */
const MISFIT = { gap: 0.03, leak: 0.01 };
const RAYS = 90;

/** Marks the see-through pixels that reach the picture's edge; the others are holes inside the ring. */
function outside({ alpha, width, height }: AlphaPicture): Uint8Array {
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let tail = 0;
  const push = (index: number): void => {
    if (seen[index] || alpha[index]! >= SOLID) return;
    seen[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1); }
  for (let head = 0; head < tail; head++) {
    const index = queue[head]!;
    const x = index % width;
    if (x > 0) push(index - 1);
    if (x < width - 1) push(index + 1);
    if (index >= width) push(index - width);
    if (index < width * (height - 1)) push(index + width);
  }
  return seen;
}

/** The largest hole: see-through pixels the ring closes in, as a mask, or null where it closes in none worth a token. */
function largestHole(picture: AlphaPicture, out: Uint8Array): Uint8Array | null {
  const { alpha, width, height } = picture;
  const label = new Int32Array(width * height);
  const queue = new Int32Array(width * height);
  let best = { label: 0, size: 0 };
  let next = 0;
  for (let start = 0; start < alpha.length; start++) {
    if (label[start] || out[start] || alpha[start]! >= SOLID) continue;
    next++;
    let tail = 0;
    label[start] = next;
    queue[tail++] = start;
    for (let head = 0; head < tail; head++) {
      const index = queue[head]!;
      const x = index % width;
      for (const neighbour of [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width]) {
        if (neighbour < 0 || neighbour >= alpha.length || label[neighbour] || out[neighbour] || alpha[neighbour]! >= SOLID) continue;
        label[neighbour] = next;
        queue[tail++] = neighbour;
      }
    }
    if (tail > best.size) best = { label: next, size: tail };
  }
  if (best.size < MIN_HOLE_SHARE * width * height) return null;
  const hole = new Uint8Array(width * height);
  for (let index = 0; index < hole.length; index++) if (label[index] === best.label) hole[index] = 1;
  return hole;
}

interface Circle { x: number; y: number; radius: number }

/** The least-squares circle through points (x² + y² = 2ax + 2by + c, by its normal equations). */
function fitCircle(points: readonly (readonly [number, number])[]): Circle | null {
  let [sxx, sxy, syy, sx, sy, sxz, syz, sz] = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const [x, y] of points) {
    const z = x * x + y * y;
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sxz += x * z; syz += y * z; sz += z;
  }
  const m = [[2 * sxx, 2 * sxy, sx], [2 * sxy, 2 * syy, sy], [2 * sx, 2 * sy, points.length]];
  const v = [sxz, syz, sz];
  const det = (a: number[][]): number => a[0]![0]! * (a[1]![1]! * a[2]![2]! - a[1]![2]! * a[2]![1]!) - a[0]![1]! * (a[1]![0]! * a[2]![2]! - a[1]![2]! * a[2]![0]!) + a[0]![2]! * (a[1]![0]! * a[2]![1]! - a[1]![1]! * a[2]![0]!);
  const d = det(m);
  if (!Number.isFinite(d) || Math.abs(d) < 1e-9) return null;
  const solve = (column: number): number => det(m.map((row, i) => row.map((value, j) => (j === column ? v[i]! : value)))) / d;
  const [a, b, c] = [solve(0), solve(1), solve(2)];
  const radius = Math.sqrt(c + a * a + b * b);
  return Number.isFinite(radius) ? { x: a, y: b, radius } : null;
}

/** The circle of an edge's outer points: those far inside it (spikes, a skull reaching into the opening) are left out, a few times over. */
function envelope(points: readonly (readonly [number, number])[]): Circle | null {
  let circle = fitCircle(points);
  for (let round = 0; round < 4 && circle; round++) {
    const { x, y, radius } = circle;
    const outer = points.filter(([px, py]) => Math.hypot(px - x, py - y) >= radius * (1 - NOTCH));
    if (outer.length < 8 || outer.length === points.length) break;
    circle = fitCircle(outer);
  }
  return circle;
}

/** Whether the art's disc in `circle` fits the hole: little of the hole lies beyond it, and none of it reaches out of the frame. */
function fits(circle: Circle, hole: Uint8Array, out: Uint8Array, width: number, height: number): boolean {
  const reach = circle.radius * UNDER_BAND;
  let [gap, holeArea, leak, discArea] = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const inside = Math.hypot(x + 0.5 - circle.x, y + 0.5 - circle.y) <= reach;
      if (hole[index]) { holeArea++; if (!inside) gap++; }
      if (inside) { discArea++; if (out[index]) leak++; }
    }
  }
  return gap <= MISFIT.gap * holeArea && leak <= MISFIT.leak * discArea;
}

/** The hole's edge: the corners of its pixels that touch the ring, so a disc of pixels fits the circle around it. */
function holeEdge(hole: Uint8Array, width: number, height: number): [number, number][] {
  const edge: [number, number][] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (!hole[index]) continue;
      if (x > 0 && !hole[index - 1]) edge.push([x, y + 0.5]);
      if (x < width - 1 && !hole[index + 1]) edge.push([x + 1, y + 0.5]);
      if (y > 0 && !hole[index - width]) edge.push([x + 0.5, y]);
      if (y < height - 1 && !hole[index + width]) edge.push([x + 0.5, y + 1]);
    }
  }
  return edge;
}

/** Squared distances to the nearest zero along one line (Felzenszwalb and Huttenlocher). */
function distanceLine(f: Float64Array, n: number, out: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) { k--; s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    out[q] = (q - v[k]!) ** 2 + f[v[k]!]!;
  }
}

/** The largest circle inside the hole: where its pixels lie farthest from the ring. */
function innerCircle(hole: Uint8Array, width: number, height: number): Circle {
  const size = Math.max(width, height);
  const grid = new Float64Array(width * height).map((_, index) => (hole[index] ? 1e12 : 0));
  const f = new Float64Array(size);
  const out = new Float64Array(size);
  const v = new Int32Array(size);
  const z = new Float64Array(size + 1);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x]!;
    distanceLine(f, height, out, v, z);
    for (let y = 0; y < height; y++) grid[y * width + x] = out[y]!;
  }
  let best = { index: 0, value: -1 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = grid[y * width + x]!;
    distanceLine(f, width, out, v, z);
    for (let x = 0; x < width; x++) if (out[x]! > best.value) best = { index: y * width + x, value: out[x]! };
  }
  return { x: (best.index % width) + 0.5, y: Math.floor(best.index / width) + 0.5, radius: Math.sqrt(best.value) };
}

/** Where a ring that does not close all round leaves the art: the circle through the first solid pixels along rays from the picture's centre. */
function openRing({ alpha, width, height }: AlphaPicture): Circle | null {
  const centre = { x: width / 2, y: height / 2 };
  const reach = Math.min(width, height) / 2;
  const hits: [number, number][] = [];
  for (let ray = 0; ray < RAYS; ray++) {
    const angle = (ray / RAYS) * Math.PI * 2;
    for (let r = 0; r < reach; r += 0.5) {
      const x = centre.x + Math.cos(angle) * r;
      const y = centre.y + Math.sin(angle) * r;
      if (alpha[Math.floor(y) * width + Math.floor(x)]! >= SOLID) { hits.push([x, y]); break; }
    }
  }
  return hits.length >= RAYS * 0.6 ? fitCircle(hits) : null;
}

/** How far the band reaches out from the opening's centre: the median of where it ends along rays, so wings in a few directions count little. */
function bandReach({ alpha, width, height }: AlphaPicture, circle: Circle): number {
  const ends: number[] = [];
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && alpha[Math.floor(y) * width + Math.floor(x)]! >= SOLID;
  const far = Math.hypot(width, height);
  for (let ray = 0; ray < RAYS; ray++) {
    const angle = (ray / RAYS) * Math.PI * 2;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    let r = circle.radius;
    while (r < far && !solid(circle.x + dx * r, circle.y + dy * r)) r += 0.5;
    if (r >= far) continue;
    while (r < far && solid(circle.x + dx * r, circle.y + dy * r)) r += 0.5;
    ends.push(r);
  }
  ends.sort((a, b) => a - b);
  return ends[Math.floor(ends.length / 2)] ?? circle.radius;
}

/** How far a hole reaches from `circle`'s centre, up, down or to a side, whichever is most: the square the art must cover. */
function holeReach(hole: Uint8Array, width: number, circle: Circle): number {
  let most = 0;
  for (let index = 0; index < hole.length; index++) {
    if (!hole[index]) continue;
    most = Math.max(most, Math.abs((index % width) + 0.5 - circle.x), Math.abs(Math.floor(index / width) + 0.5 - circle.y));
  }
  return most;
}

/** The shape of a hole as a picture's alpha: opaque inside, the ring's own soft edge where it meets the hole. */
function shapeOf(hole: Uint8Array, { alpha, width }: AlphaPicture): Uint8Array {
  const shape = new Uint8Array(hole.length);
  for (let index = 0; index < hole.length; index++) {
    if (hole[index]) { shape[index] = 255; continue; }
    const x = index % width;
    const touches = (x > 0 && hole[index - 1]) || (x < width - 1 && hole[index + 1]) || hole[index - width] || hole[index + width];
    if (touches) shape[index] = 255 - alpha[index]!;
  }
  return shape;
}

/**
 * Finds where a ring's picture leaves the token's art to show, from its transparency: the hole the
 * band closes in (or, for a ring open somewhere, the circle the band's inner edge draws), the width
 * that puts the band on the square's edge, and a shape where the hole is clearly no circle. Null
 * where the picture has no opening for a token (no transparency inside, or a solid picture).
 */
export function findOpening(picture: AlphaPicture): FoundOpening | null {
  const { width, height } = picture;
  const half = width / 2;
  const out = outside(picture);
  const hole = largestHole(picture, out);
  let circle = hole ? envelope(holeEdge(hole, width, height)) : openRing(picture);
  if (!circle || circle.radius < 2) return null;
  let shape: Uint8Array | undefined;
  let holeReachesTo: number | undefined;
  if (hole && !fits(circle, hole, out, width, height)) {
    shape = shapeOf(hole, picture);
    circle = innerCircle(hole, width, height);
    holeReachesTo = holeReach(hole, width, circle) / half;
  }
  const reach = bandReach(picture, circle) / half;
  const aspect = Math.abs(height / width - 1) > 0.01 ? height / width : undefined;
  return {
    opening: { x: (circle.x - half) / half, y: (circle.y - height / 2) / half, radius: circle.radius / half, ...(holeReachesTo !== undefined && { reach: holeReachesTo }) },
    ...(aspect !== undefined && { aspect }),
    span: clamp(1 / Math.max(reach, 1e-3), MIN_SPAN, MAX_FIRST_SPAN),
    ...(shape && { shape }),
  };
}
