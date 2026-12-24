import type { LookBox } from './lookLayout';
import type { LookOver } from './lookTypes';

/**
 * Where a token's art rises over its ring: a slice around the token's centre, open toward `at` (degrees clockwise from
 * the art's top, so it turns with the token) and `width` degrees wide. Inside the slice the art lies over the ring and
 * past it; everywhere else the ring cuts it.
 */
export interface OverArc {
  readonly at: number;
  readonly width: number;
}

/** What art over the ring starts as: its upper half. */
export const TOP_ARC: OverArc = Object.freeze({ at: 0, width: 180 });
/** The narrowest slice still shows something; at the widest its two ends stay apart, to be taken hold of. */
export const ARC_WIDTH = { min: 20, max: 340 } as const;

const FULL = 360;
/** `degrees` within one turn, from 0. */
export const turned = (degrees: number): number => ((degrees % FULL) + FULL) % FULL;

const round = (degrees: number): number => Math.round(degrees * 10) / 10;

/** A slice as it may be stored: within a turn and the range of widths. */
export const overArc = (at: number, width: number): OverArc => ({ at: round(turned(at)) % FULL, width: round(Math.min(ARC_WIDTH.max, Math.max(ARC_WIDTH.min, width))) });

/** The slice a look's art comes over the ring in; null for none, and for a painted mask. */
export function arcOf(over: LookOver | null | undefined): OverArc | null {
  if (over === undefined || over === null) return null;
  if (over === 'top') return TOP_ARC;
  return 'mask' in over ? null : overArc(over.at, over.width);
}

/** x, y pairs around the token's centre. */
export type Polygon = number[];

/** The unit vector toward `degrees` clockwise from the top. */
export function toward(degrees: number): readonly [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [Math.sin(radians), -Math.cos(radians)];
}

/** A step this wide between two points at `OUT` times the reach leaves nothing within the reach out. */
const STEP = 45;
const OUT = 1.1;

/** The corner of `box` farthest from the token's centre. */
const reachOf = ({ x, y, width, height }: LookBox): number => Math.hypot(Math.max(Math.abs(x), Math.abs(x + width)), Math.max(Math.abs(y), Math.abs(y + height)));

/** The slice's outer points, from one side to the other, past everything of `box`. */
function rim({ at, width }: OverArc, box: LookBox): (readonly [number, number])[] {
  const steps = Math.ceil(width / STEP);
  const reach = reachOf(box) * OUT;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const [x, y] = toward(at - width / 2 + (width * step) / steps);
    return [x * reach, y * reach] as const;
  });
}

/** The slice as one outline around all it holds of `box`: the token's centre, then its rim. */
export const arcOutline = (arc: OverArc, box: LookBox): Polygon => [0, 0, ...rim(arc, box).flat()];

/** `polygon` (convex) cut by the half plane where `inside` holds, the edges met where `cross` says. */
function cut(polygon: Polygon, inside: (x: number, y: number) => boolean, cross: (ax: number, ay: number, bx: number, by: number) => [number, number]): Polygon {
  const out: Polygon = [];
  const count = polygon.length / 2;
  for (let i = 0; i < count; i++) {
    const [ax, ay] = [polygon[i * 2]!, polygon[i * 2 + 1]!];
    const j = (i + 1) % count;
    const [bx, by] = [polygon[j * 2]!, polygon[j * 2 + 1]!];
    const [aIn, bIn] = [inside(ax, ay), inside(bx, by)];
    if (aIn) out.push(ax, ay);
    if (aIn !== bIn) out.push(...cross(ax, ay, bx, by));
  }
  return out;
}

const atX = (x: number) => (ax: number, ay: number, bx: number, by: number): [number, number] => [x, ay + ((by - ay) * (x - ax)) / (bx - ax)];
const atY = (y: number) => (ax: number, ay: number, bx: number, by: number): [number, number] => [ax + ((bx - ax) * (y - ay)) / (by - ay), y];

/** What of `polygon` (convex) lies in `box`; empty where nothing does. */
export function withinBox(polygon: Polygon, box: LookBox): Polygon {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  let out = cut(polygon, (x) => x >= box.x, atX(box.x));
  out = cut(out, (x) => x <= right, atX(right));
  out = cut(out, (_, y) => y >= box.y, atY(box.y));
  return cut(out, (_, y) => y <= bottom, atY(bottom));
}

/** What the slice holds of `box`, in convex pieces side by side. */
export function arcPieces(arc: OverArc, box: LookBox): Polygon[] {
  const points = rim(arc, box);
  return points.slice(1).flatMap((point, index) => {
    const piece = withinBox([0, 0, ...points[index]!, ...point], box);
    return piece.length >= 6 ? [piece] : [];
  });
}
