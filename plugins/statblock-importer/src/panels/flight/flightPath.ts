import type { Rect } from '../panelGeometry';

/**
 * A book's flight: its cover travelling between a place a book stands (its card on Atlas's Books tab, its book in the
 * stash) and its panel's pages, so opening, minimizing and restoring read as one book moving. Rectangles here are in
 * CSS pixels of the window, from its top left corner.
 */

/** What a flight shows on its way: the book's cover, or a plain book's face where it has none. */
export type FlightFace = { readonly kind: 'cover'; readonly src: string } | { readonly kind: 'plain' };

/** One end of a flight: the box the face fills there, the radius of its corners there, and whether it has the stash card's fine frame. */
export interface FlightEnd {
  readonly rect: Rect;
  readonly corner: number;
  readonly framed: boolean;
}

/** How an end looks, apart from where it is. */
export type EndLook = Omit<FlightEnd, 'rect'>;

/** What a face still has of the flight it goes on from: its lean and its lift, which wear off on the new way. */
export interface Carried {
  readonly rotate: number;
  readonly lift: number;
}

/** How far a face stood off the way it turned to, as it turned: its centre, its box and its lean. */
export interface Offset {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotate: number;
}

/** A turn toward another end at `at`, a share of the flight's time: what the face was `by` off the new way wears off. */
export interface Turn {
  readonly at: number;
  readonly by: Offset;
}

/** The face's way from `from` to `to`; `panel` names the end where the panel's pages stand. */
export interface Flight {
  readonly from: FlightEnd;
  readonly to: FlightEnd;
  readonly face: FlightFace;
  readonly panel: 'from' | 'to';
  readonly carried?: Carried;
  readonly turn?: Turn;
}

/** Where the face stands at a moment of its flight. */
export interface FacePose {
  /** Its centre. */
  readonly x: number;
  readonly y: number;
  /** Its box before it turns. */
  readonly width: number;
  readonly height: number;
  /** Degrees, clockwise. */
  readonly rotate: number;
  /** How far it is lifted off what it lies on, 0 to 1: its shadow. */
  readonly lift: number;
  /** How far it looks like its `to` end and no more like its `from` end, 0 to 1. */
  readonly blend: number;
}

/** Shortest and longest flight: a short hop still reads as a move, a long one never drags. */
export const FLIGHT_MS = { least: 380, most: 480 } as const;
/** Each pixel of the way adds this much time to the shortest flight. */
const MS_PER_PX = 0.09;
/**
 * The travel follows a critically damped spring of this stiffness (per flight duration): it leaves quickly, with no
 * jolt, and comes to rest softly, as a book carried and set down by hand.
 */
const STIFFNESS = 6.5;
/** How far the way bows up from a straight line, as a share of its length, and at most. */
const BOW = { share: 0.16, most: 130 } as const;
/** How much larger the face grows as it lifts, at the top of its lift. */
const LIFT_GROWTH = 0.05;
/** How far it leans into its travel at the top of its lift, in degrees for a way all across. */
const LEAN = 2.5;

const centreOf = (rect: Rect): { x: number; y: number } => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });

const spring = (t: number): number => 1 - (1 + STIFFNESS * t) * Math.exp(-STIFFNESS * t);

/** The share of the way travelled at `t`, a share of the flight's time: 0 at its start, 1 at its end. */
export function travelAt(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return spring(clamped) / spring(1);
}

/** How long a flight takes, by the length of its way. */
export function flightDuration(flight: Pick<Flight, 'from' | 'to'>): number {
  const a = centreOf(flight.from.rect);
  const b = centreOf(flight.to.rect);
  return Math.min(FLIGHT_MS.most, Math.max(FLIGHT_MS.least, FLIGHT_MS.least + MS_PER_PX * Math.hypot(b.x - a.x, b.y - a.y)));
}

/** The point the way bows toward: off its middle, upward, so the book rises off one place and comes down onto the other. */
function bowPoint(a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return a;
  const across = Math.min(BOW.most, BOW.share * length) / length;
  // Of the two ways across the line, the one that points up; on a level way that is either, so up it is.
  const [px, py] = dx > 0 ? [dy, -dx] : [-dy, dx];
  return { x: (a.x + b.x) / 2 + px * across, y: (a.y + b.y) / 2 + py * across };
}

/** A size `share` of the way from `a` to `b`, by ratio, so growing a box looks even all the way. */
const grow = (a: number, b: number, share: number): number => a * (b / a) ** share;

/** How much of a turn at `at` is left at `t`: all of it as it turns, none at the flight's end, wearing off as it travels. */
export function turnLeft(at: number, t: number): number {
  const from = travelAt(at);
  return from >= 1 ? 0 : Math.min(1, Math.max(0, 1 - (travelAt(t) - from) / (1 - from)));
}

/** Where the face of `flight` stands at `t`, a share of its time. */
export function poseAt(flight: Pick<Flight, 'from' | 'to' | 'carried' | 'turn'>, t: number): FacePose {
  const pose = wayAt(flight, t);
  if (!flight.turn) return pose;
  const { at, by } = flight.turn;
  const left = turnLeft(at, t);
  return { ...pose, x: pose.x + by.x * left, y: pose.y + by.y * left, width: pose.width + by.width * left, height: pose.height + by.height * left, rotate: pose.rotate + by.rotate * left };
}

/**
 * `flight` turned at `at`, a share of its time, toward `to`: from there the face heads for `to` on the way it would have
 * taken there from the start, setting out from where it was, so it neither jumps nor stops.
 */
export function turnedFlight(flight: Flight, at: number, to: FlightEnd): Flight {
  const next: Flight = { from: flight.from, to, face: flight.face, panel: flight.panel, ...(flight.carried && { carried: flight.carried }) };
  const was = poseAt(flight, at);
  const now = wayAt(next, at);
  return { ...next, turn: { at, by: { x: was.x - now.x, y: was.y - now.y, width: was.width - now.width, height: was.height - now.height, rotate: was.rotate - now.rotate } } };
}

/** Where the face stands at `t` on the way from `from` to `to`, before any turn. */
function wayAt(flight: Pick<Flight, 'from' | 'to' | 'carried'>, t: number): FacePose {
  const u = travelAt(t);
  const a = centreOf(flight.from.rect);
  const b = centreOf(flight.to.rect);
  const c = bowPoint(a, b);
  const rise = Math.sin(Math.PI * u);
  const across = Math.hypot(b.x - a.x, b.y - a.y);
  const lean = across === 0 ? 0 : (LEAN * (b.x - a.x)) / across;
  const size = 1 + LIFT_GROWTH * rise;
  const carried = flight.carried ?? { rotate: 0, lift: 0 };
  return {
    x: (1 - u) ** 2 * a.x + 2 * u * (1 - u) * c.x + u ** 2 * b.x,
    y: (1 - u) ** 2 * a.y + 2 * u * (1 - u) * c.y + u ** 2 * b.y,
    width: grow(flight.from.rect.width, flight.to.rect.width, u) * size,
    height: grow(flight.from.rect.height, flight.to.rect.height, u) * size,
    rotate: lean * rise + carried.rotate * (1 - u),
    lift: Math.max(rise, carried.lift * (1 - u)),
    blend: smoothstep(0.2, 0.8, u),
  };
}

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** The face's box at `pose`, before it turns. */
export function boxOf(pose: Pick<FacePose, 'x' | 'y' | 'width' | 'height'>): Rect {
  return { x: pose.x - pose.width / 2, y: pose.y - pose.height / 2, width: pose.width, height: pose.height };
}

/**
 * The largest box of `ratio` (width over height) in the middle of `box`: where a cover stands on pages of another
 * shape. A box within a pixel of that shape is the box itself, as pages sized in whole pixels are.
 */
export function fitInside(box: Rect, ratio: number): Rect {
  const width = Math.min(box.width, box.height * ratio);
  const height = width / ratio;
  if (box.width - width < 1 && box.height - height < 1) return box;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

/** How a panel's frame moves with the face: CSS `translate` in pixels, `rotate` in degrees and `scale`, about its centre. */
export interface FrameMotion {
  readonly x: number;
  readonly y: number;
  readonly rotate: number;
  readonly scale: number;
}

/**
 * The frame's move that lays its pages (`pages`, inside its box `frame`) on the face at `pose`: the panel travels and
 * grows with its cover as one thing, its own shape kept.
 */
export function frameMotion(frame: Rect, pages: Rect, pose: FacePose): FrameMotion {
  const scale = Math.sqrt((pose.width / pages.width) * (pose.height / pages.height));
  const f = centreOf(frame);
  const p = centreOf(pages);
  const turn = (pose.rotate * Math.PI) / 180;
  const [ox, oy] = [(p.x - f.x) * scale, (p.y - f.y) * scale];
  return {
    x: pose.x - f.x - (ox * Math.cos(turn) - oy * Math.sin(turn)),
    y: pose.y - f.y - (ox * Math.sin(turn) + oy * Math.cos(turn)),
    rotate: pose.rotate,
    scale,
  };
}

/**
 * The flight that goes on from `pose` of another flight to `to`, from where its face is and as it leans and lifts
 * there: a second press never snaps it back.
 */
export function flightFrom(pose: FacePose, look: EndLook, to: FlightEnd, face: FlightFace, panel: Flight['panel']): Flight {
  return { from: { rect: boxOf(pose), ...look }, to, face, panel, carried: { rotate: pose.rotate, lift: pose.lift } };
}

/** How the face of `flight` looks at `pose`: the look of the end it is nearer to. */
export function lookAt(flight: Pick<Flight, 'from' | 'to'>, pose: Pick<FacePose, 'blend'>): EndLook {
  const { corner, framed } = pose.blend < 0.5 ? flight.from : flight.to;
  return { corner, framed };
}
