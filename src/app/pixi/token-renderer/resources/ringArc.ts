import type { Point } from '../../../types/visionTypes';

const TURN = Math.PI * 2;
const DOWN = Math.PI / 2;
/** A bar along the ring, in UI units: its groove, what its rim adds on either side, and how far from the ring's outer edge the first one lies. */
export const ARC = { groove: 3.3, rim: 0.9, inset: 0.3 } as const;
/** From one bar's middle to the next one's: they share a rim. */
const PITCH = ARC.groove + ARC.rim;
/** The most of the ring the bars take: a condition badge may lie on it beside them, at the lower left, and would hide what little is left of a token's hit points. */
const LONGEST = 0.21 * TURN;
/** A press beside a bar this thin still counts. */
const SLACK = 1.5;

/** One bar along the lower edge of a token's ring, in UI units about the token's middle. It fills from left to right, against the clock. */
export interface RingArc {
  /** Its middle line. */
  readonly radius: number;
  /** The angle of its left end, and how far it goes to the right one. */
  readonly start: number;
  readonly sweep: number;
}

/** The `index`th bar from outside of a token whose ring reaches `reach` from its middle, as long as a bar `width` wide. */
export function ringArc(index: number, reach: number, width: number): RingArc {
  const outermost = reach - ARC.inset - ARC.rim - ARC.groove / 2;
  // All of a token's bars span one angle: their ends lie on one line
  const sweep = Math.min(LONGEST, Math.max(0, width - ARC.groove) / outermost);
  return { radius: outermost - index * PITCH, start: DOWN + sweep / 2, sweep };
}

/** Where `share` (0 to 1) of the bar ends. */
export const arcAngle = ({ start, sweep }: RingArc, share: number): number => start - sweep * share;

/** The point of the bar's middle line at `share` of it. */
export function arcPoint(arc: RingArc, share: number): Point {
  const angle = arcAngle(arc, share);
  return { x: Math.cos(angle) * arc.radius, y: Math.sin(angle) * arc.radius };
}

/** Which of `arcs` lies at a point, the nearest where two are close; -1 for none. */
export function arcAt(arcs: readonly RingArc[], { x, y }: Point): number {
  const distance = Math.hypot(x, y);
  const aside = Math.abs(Math.atan2(y, x) - DOWN);
  let nearest = -1;
  let least = ARC.groove / 2 + ARC.rim + SLACK;
  arcs.forEach(({ radius, sweep }, i) => {
    const off = Math.abs(distance - radius);
    if (off > least || aside > sweep / 2 + least / radius) return;
    nearest = i;
    least = off;
  });
  return nearest;
}
