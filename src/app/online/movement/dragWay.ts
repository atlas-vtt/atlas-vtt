import type { Point } from './wallCollision.ts';

/** The most corners a way holds beside its start: with its start and landing they fit a live message's ruler. */
export const MAX_WAY_CORNERS = 40;

/** A corner of a way: set by hand (a waypoint), or one the way bends at to go around a wall. */
interface WayCorner extends Point {
  readonly set?: true;
}

/**
 * The way a dragged token goes, as its ruler shows and measures it: where it began, its corners, and
 * the place it would land on now. The player's page and the GM work it out by the same functions
 * from the same places, so the GM never has to take a page's word for how far a token went.
 */
export interface DragWay {
  /** Where the way began, then each corner. */
  readonly corners: readonly WayCorner[];
  readonly landing: Point;
}

/** What a way is worked out by: the scene's walls and grid for one token. */
export interface WayRules {
  /** Whether a token goes from `from` to `to` without a wall in its way. */
  readonly reaches: (from: Point, to: Point) => boolean;
  /** Where a token moving from `from` towards `to` comes to rest. */
  readonly land: (from: Point, to: Point) => Point;
  /** The place a token put down at a point stands on; the point itself where nothing snaps. */
  readonly snap: (point: Point) => Point;
  /** A cell's size in world pixels. */
  readonly cell: number;
}

/** How far a token may still go, and what a way costs it, in the same unit. */
export interface WayLimit {
  readonly left: number;
  readonly cost: (path: readonly Point[]) => number;
}

/** A token on its way: the way, and the place itself, which between cells is not the landing's. */
export interface WayStep {
  readonly way: DragWay;
  readonly at: Point;
}

/** Directions looked in for a shorter bend: a square grid's eight and a hex grid's six are among them. */
const DIRECTIONS = 24;
/** How often a rope is gone over at most: each bend that gives may loosen the one beside it. */
const TIGHTENINGS = 6;
/** How many cells a bend is moved at most in one of them. */
const PULLS = 32;
/** A cost this much past what is left still is within it: 30 ft worked out as 30.000000001 is 30. */
const TOLERANCE = 1e-6;

const same = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** A way that begins at `at` and has not left it. */
export function wayFrom(at: Point, rules: Pick<WayRules, 'snap'>): WayStep {
  const start = rules.snap(at);
  return { way: { corners: [start], landing: start }, at: { x: at.x, y: at.y } };
}

/** The points a way runs through, its start first and its landing last. */
export function wayPath({ corners, landing }: DragWay): Point[] {
  return [...corners, landing].map(({ x, y }) => ({ x, y }));
}

/** The way with a corner set at its landing; the same way where one stands there already, or it holds no more. */
export function withCorner(way: DragWay): DragWay {
  const last = way.corners.at(-1)!;
  if (same(last, way.landing) || way.corners.length > MAX_WAY_CORNERS) return way;
  return { ...way, corners: [...way.corners, { ...way.landing, set: true }] };
}

/** The bend `bend` between `from` and `to` pulled tight: moved cell by cell to where the way around the wall is shortest. */
function pulledTight(from: Point, bend: Point, to: Point, rules: WayRules): Point {
  let best = bend;
  let length = apart(from, bend) + apart(bend, to);
  for (let pull = 0, moved = true; moved && pull < PULLS; pull += 1) {
    moved = false;
    const around = best;
    for (let direction = 0; direction < DIRECTIONS; direction += 1) {
      const angle = (direction / DIRECTIONS) * 2 * Math.PI;
      const place = rules.snap({ x: around.x + Math.cos(angle) * rules.cell, y: around.y + Math.sin(angle) * rules.cell });
      const through = apart(from, place) + apart(place, to);
      if (through < length - 0.5 && rules.reaches(from, place) && rules.reaches(place, to)) {
        best = place;
        length = through;
        moved = true;
      }
    }
  }
  return best;
}

/** The corners with every bend around a wall let go of where the ones beside it reach each other, and pulled tight where not, until nothing gives. */
function tightened(corners: readonly WayCorner[], landing: Point, rules: WayRules): WayCorner[] {
  const rope = [...corners];
  for (let pass = 0; pass < TIGHTENINGS; pass += 1) {
    let gave = false;
    for (let index = rope.length - 1; index > 0; index -= 1) {
      const bend = rope[index]!;
      if (bend.set === true) continue;
      const before = rope[index - 1]!;
      const after = rope[index + 1] ?? landing;
      if (rules.reaches(before, after)) {
        rope.splice(index, 1);
        gave = true;
        continue;
      }
      const tight = pulledTight(before, bend, after, rules);
      if (tight !== bend) gave = true;
      rope[index] = tight;
    }
    if (!gave) break;
  }
  return rope;
}

/**
 * The way once the token has moved on to `at`, like a rope drawn behind it: it bends where a wall
 * comes between its last corner and the token, and lets go of a bend once the corner before it
 * reaches the token again. Corners set by hand stay.
 */
export function wayTo(way: DragWay, at: Point, rules: WayRules): DragWay {
  const landing = rules.snap(at);
  if (same(landing, way.landing)) return { ...way, landing };
  const corners = [...way.corners];
  const sees = rules.reaches(corners.at(-1)!, landing);
  if (!sees && !same(corners.at(-1)!, way.landing) && corners.length <= MAX_WAY_CORNERS) corners.push(way.landing);
  return { corners: tightened(corners, landing, rules), landing };
}

/** The farthest place from the way's last corner towards `to` whose way costs no more than is left. */
function withinLimit({ corners }: DragWay, to: Point, rules: WayRules, { left, cost }: WayLimit): Point {
  const from = corners.at(-1)!;
  const at = (share: number): Point => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
  const affordable = (point: Point): boolean => cost([...corners, rules.snap(point)]) <= left + TOLERANCE;
  if (affordable(to)) return to;
  const steps = Math.ceil(apart(from, to) / (rules.cell / 4));
  let reached = 0;
  for (let beyond = steps; beyond - reached > 1;) {
    const middle = Math.floor((reached + beyond) / 2);
    if (affordable(at(middle / steps))) reached = middle;
    else beyond = middle;
  }
  return at(steps === 0 ? 0 : reached / steps);
}

/**
 * The token moves on towards `to`: up to the first wall in its way, and with a `limit` no farther
 * than it may still go along its way. Where not even a part of the move is left it stays.
 */
export function follow(step: WayStep, to: Point, rules: WayRules, limit: WayLimit | null = null): WayStep {
  const towards = (target: Point): WayStep => {
    const at = rules.land(step.at, target);
    return { way: wayTo(step.way, at, rules), at };
  };
  if (limit === null) return towards(to);
  const fits = ({ way }: WayStep): boolean => limit.cost(wayPath(way)) <= limit.left + TOLERANCE;
  const straight = towards(withinLimit(step.way, to, rules, limit));
  if (fits(straight)) return straight;
  // A bend made the way longer than the straight line promised: what is left counts from the bend.
  const bent = towards(withinLimit(straight.way, straight.at, rules, limit));
  return fits(bent) ? bent : step;
}

/**
 * The points of a way that ends put down at `at`, or null where that is farther than the token may
 * still go: a wall can push a drop onto a dearer place than the one the way led to.
 */
export function putDownWay(way: DragWay, at: Point, rules: WayRules, limit: WayLimit | null = null): Point[] | null {
  const path = wayPath(wayTo(way, at, rules));
  return limit !== null && limit.cost(path) > limit.left + TOLERANCE ? null : path;
}

/** The way through `via`, the corners a page says were set by hand: those the way does not have yet are gone to and set, in their order. */
export function through(step: WayStep, via: readonly Point[], rules: WayRules, limit: WayLimit | null = null): WayStep {
  const known = step.way.corners.filter(({ set }) => set === true).length;
  return via.slice(known).reduce((now, corner) => {
    const there = follow(now, corner, rules, limit);
    return { ...there, way: withCorner(there.way) };
  }, step);
}

/** The corners of a way that were set by hand. */
export const setCorners = ({ corners }: DragWay): Point[] => corners.filter(({ set }) => set === true).map(({ x, y }) => ({ x, y }));
