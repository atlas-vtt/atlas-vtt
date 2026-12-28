import type { Erasures } from '../online/protocol/erasures';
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
  readonly erasures?: Erasures;
}

/** What art over the ring starts as: its upper half. */
export const TOP_ARC: OverArc = Object.freeze({ at: 0, width: 180 });
const FULL = 360;
/**
 * The narrowest slice still shows something; at the widest its two ends stay apart, to be taken hold of. Opened as far as
 * `closes`, it is the `full` turn: no gap in between, which would only show as a notch.
 */
export const ARC_WIDTH = { min: 20, max: 340, closes: 350, full: FULL } as const;
/** Whether the art comes over the ring all the way round: such a slice has no ends. */
export const isFullTurn = ({ width }: OverArc): boolean => width >= FULL;
/** `degrees` within one turn, from 0. */
export const turned = (degrees: number): number => ((degrees % FULL) + FULL) % FULL;

const round = (degrees: number): number => Math.round(degrees * 10) / 10;

/** A slice as it may be stored: within a turn and the range of widths. */
export const overArc = (at: number, width: number): OverArc => ({ at: round(turned(at)) % FULL, width: width >= ARC_WIDTH.closes ? FULL : round(Math.min(ARC_WIDTH.max, Math.max(ARC_WIDTH.min, width))) });

/** The slice a look's art comes over the ring in; null for none, and for a painted mask. */
export function arcOf(over: LookOver | null | undefined): OverArc | null {
  if (over === undefined || over === null) return null;
  if (over === 'top') return TOP_ARC;
  return 'mask' in over ? null : { ...overArc(over.at, over.width), ...(over.erasures?.length && { erasures: over.erasures }) };
}

/** x, y pairs around the token's centre. */
export type Polygon = number[];

/** The unit vector toward `degrees` clockwise from the top. */
export function toward(degrees: number): readonly [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [Math.sin(radians), -Math.cos(radians)];
}

/**
 * How the slice is cut out of the art drawn a second time, over the ring. The art lies whole under it already, so the
 * copy starts just inside the ring: from the token's centre on it would lay the art's soft shadows down twice and cover
 * what lies on the art, and the part the ring closes would stand out as a wedge of another shade. It comes in between
 * two radii, and at its two ends over some degrees, where a shadow that falls on the ring would else stop at a line.
 */
export interface ArcCut {
  readonly arc: OverArc;
  /** The copy is not there within `none` of the token's centre, and all there from `full`. */
  readonly none: number;
  readonly full: number;
}

/** Degrees the art takes to come in from an end of its slice. */
export const SOFT_END = 3;
/** The copy comes in between these, by the radius of the ring's opening: past the shade the inner edge of a ring casts on the art. */
const COMES_IN = { none: 0.85, full: 0.92 } as const;

export const arcCut = (arc: OverArc, opening: number): ArcCut => ({ arc, none: opening * COMES_IN.none, full: opening * COMES_IN.full });

/** The corner of `box` farthest from the token's centre. */
const reachOf = ({ x, y, width, height }: LookBox): number => Math.hypot(Math.max(Math.abs(x), Math.abs(x + width)), Math.max(Math.abs(y), Math.abs(y + height)));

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

/** Shades between nothing and the whole art where it comes in: finer than a map shows. */
const SHADES = 5;
/** The widest one piece reaches around the centre, so its straight inner edge follows the ring. */
const STEP = 12;
/** So far past the reach that a piece's straight outer edge leaves nothing of the art out. */
const OUT = 1.1;

/** What a slice holds of the art at one strength: convex pieces side by side, none of them under another shade's. */
export interface ArcShade {
  readonly alpha: number;
  readonly pieces: readonly Polygon[];
}

/** The slice's segments around the centre, each with its shade (`SHADES` for whole): finer ones at its two soft ends, which a full turn has not. */
function segments(arc: OverArc): { from: number; to: number; shade: number }[] {
  const { at, width } = arc;
  const start = at - width / 2;
  if (isFullTurn(arc)) {
    const around = Math.ceil(FULL / STEP);
    return Array.from({ length: around }, (_, i) => ({ from: start + (FULL * i) / around, to: start + (FULL * (i + 1)) / around, shade: SHADES }));
  }
  const soft = SOFT_END / SHADES;
  const whole = width - 2 * SOFT_END;
  const steps = Math.ceil(whole / STEP);
  return [
    ...Array.from({ length: SHADES }, (_, i) => ({ from: start + i * soft, to: start + (i + 1) * soft, shade: i })),
    ...Array.from({ length: steps }, (_, i) => ({ from: start + SOFT_END + (whole * i) / steps, to: start + SOFT_END + (whole * (i + 1)) / steps, shade: SHADES })),
    ...Array.from({ length: SHADES }, (_, i) => ({ from: start + width - (i + 1) * soft, to: start + width - i * soft, shade: i })),
  ];
}

/** What the cut holds of art laid over `box`, by strength; strengths that hold nothing are left out. */
export function arcShades({ arc, none, full }: ArcCut, box: LookBox): ArcShade[] {
  const far = Math.max(reachOf(box), full) * OUT;
  const radiusOf = (shade: number): number => none + ((full - none) * shade) / SHADES;
  const pieces: Polygon[][] = Array.from({ length: SHADES + 1 }, () => []);
  for (const { from, to, shade } of segments(arc)) {
    const [ax, ay] = toward(from);
    const [bx, by] = toward(to);
    const add = (level: number, near: number, away: number): void => {
      const piece = withinBox([ax * near, ay * near, bx * near, by * near, bx * away, by * away, ax * away, ay * away], box);
      if (piece.length >= 6) pieces[level]!.push(piece);
    };
    for (let inner = 0; inner < shade; inner++) add(inner, radiusOf(inner), radiusOf(inner + 1));
    add(shade, radiusOf(shade), far);
  }
  return pieces.flatMap((held, shade) => (held.length > 0 ? [{ alpha: shade === SHADES ? 1 : (shade + 0.5) / SHADES, pieces: held }] : []));
}
