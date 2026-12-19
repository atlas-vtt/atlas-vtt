import type { Rect } from '../panelGeometry';
import { flightFrames, turnAt, type FrameAt } from './flightFrames';
import type { Flight, FlightEnd } from './flightPath';
import { keepTime, type FlightView } from './FlightView';

/** The cover giving way to the page under it, and a face sliding onto pages that moved as it landed. */
export const GIVE_WAY_MS = 180;
/** Up to this share of its time a flight whose pages move turns toward them on its way; later it slides onto them. */
const TURN_BEFORE = 0.8;

/** A flight under way; a turn toward pages that moved changes its way and what plays it, not the flight. */
export interface Active {
  flight: Flight;
  readonly view: FlightView;
  moving: Animation;
  readonly duration: number;
  /** How its frame travels with the face; null where the frame keeps still. */
  frameAt: FrameAt | null;
  frameMoving: Animation | null;
  /** The face's width over height. */
  readonly ratio: number;
  /** It flies onto the panel's pages (an open, a restore): it follows them while they move until it gives way. */
  readonly onto: boolean;
  /** What it does once it lands, where it does not wait on the page. */
  readonly landed?: () => void;
  /** Watches and timers of a face following its pages or waiting on its page. */
  readonly stops: (() => void)[];
  /** Whether a follow of its pages waits for the next frame. */
  following: boolean;
  /** Hands its cover to two pages to turn open, where it brings one down on them; whether they took it. */
  handOver?: () => boolean;
}

const sameBox = (a: Rect, b: Rect): boolean => Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5 && Math.abs(a.width - b.width) <= 0.5 && Math.abs(a.height - b.height) <= 0.5;

/** How far `active` is, a share of its time. */
export function shareOf(active: Active): number {
  return Math.min(1, Number(active.moving.currentTime ?? active.duration) / active.duration);
}

/**
 * Turns `active`, flying onto pages in `frame` (laid out in `box`), toward `end` where they are now: on its way its face
 * and frame turn and go on from where they are; near its end, or landed, the face slides onto them. Whether it plays
 * its way anew, which then lands of its own.
 */
export function aimAt(active: Active, frame: HTMLElement, box: Rect, end: FlightEnd): boolean {
  if (sameBox(end.rect, active.flight.to.rect)) return false;
  const t = shareOf(active);
  if (t >= TURN_BEFORE) {
    active.flight = { from: active.flight.from, to: end, face: active.flight.face, panel: active.flight.panel };
    active.view.slide(end.rect, GIVE_WAY_MS);
    return false;
  }
  const turned = turnAt(active.flight, active.frameAt, t, box, end);
  const { moving, frameMoving } = active;
  active.view.dress(turned.flight.from, turned.flight.from.rect, end, end.rect);
  const frames = flightFrames(turned.flight, active.view.size, turned.frame);
  active.flight = turned.flight;
  active.frameAt = turned.frame;
  active.frameMoving = frames.frame && frame.animate(frames.frame, { duration: active.duration, easing: 'linear' });
  if (active.frameMoving) keepTime(active.frameMoving, moving);
  frameMoving?.cancel();
  active.moving = active.view.play(frames, active.duration, moving);
  return true;
}

/** Calls `moved` as the page lays out anew the pages in `frame` that `active` flies onto, until it stops. */
export function watchPages(active: Active, frame: HTMLElement, moved: () => void): void {
  const Watch = frame.ownerDocument.defaultView?.MutationObserver;
  if (!Watch) return;
  const watch = new Watch(moved);
  watch.observe(frame, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'data-side'] });
  active.stops.push(() => watch.disconnect());
}
