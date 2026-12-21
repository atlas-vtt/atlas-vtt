import type { Rect } from '../panelGeometry';
import { flightFrames, turnAt, type FrameAt } from './flightFrames';
import { flightFrom, type EndLook, type FacePose, type Flight, type FlightEnd, type FlightFace } from './flightPath';
import { pagesDrawn } from './flightPlaces';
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

/** Calls `ready` once `host`'s pages have drawn or after `holdMs` at most, stopping both watches with `active`. */
export function waitPagesDrawn(active: Active, host: HTMLElement, doc: Document, holdMs: number, ready: () => void): void {
  const win = doc.defaultView;
  if (!win || pagesDrawn(host)) { ready(); return; }
  const Watch = win.MutationObserver;
  const watch = new Watch(() => { if (pagesDrawn(host)) ready(); });
  watch.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-drawn'] });
  const late = win.setTimeout(ready, holdMs);
  active.stops.push(() => watch.disconnect(), () => win.clearTimeout(late));
}

/** A face fading out where it is, its panel closed under it. */
const CLOSE_FADE_MS = 160;
/** Default corner radius for an external preview card when none is reported. */
const CARD_PREVIEW_CORNER = 8;

/** Whether `doc`'s window asks for reduced motion: then panels come and go with their plain fade. */
export function reducedMotion(doc: Document): boolean {
  return doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Freezes `active` where it stands and fades its face out over `CLOSE_FADE_MS`. */
export function fadeOutActive(active: Active): void {
  for (const stop of active.stops.splice(0)) stop();
  active.frameMoving?.pause();
  active.view.freeze();
  const gone = (): void => active.view.remove();
  void active.view.fadeOut(CLOSE_FADE_MS).finished.then(gone, gone);
}

/** Drops `active` immediately: cancels its watches, frame animation, and view. */
export function dropActive(active: Active): void {
  for (const stop of active.stops.splice(0)) stop();
  active.frameMoving?.cancel();
  active.view.remove();
}

/** Flight path for an external stash card entering (`'from'`) or leaving (`'to'`) the stash. */
export function cardFlight(
  panel: Flight['panel'],
  face: FlightFace,
  preview: Rect,
  corner: number | null,
  card: { readonly rect: Rect; readonly look: EndLook } | null,
  now: { readonly pose: FacePose; readonly look: EndLook } | null,
): Flight | null {
  const previewEnd: FlightEnd = { rect: preview, corner: corner ?? CARD_PREVIEW_CORNER, framed: false };
  if (panel === 'from') {
    if (!card) return null;
    const to: FlightEnd = { rect: card.rect, ...card.look };
    return now ? flightFrom(now.pose, now.look, to, face, 'from') : { from: previewEnd, to, face, panel: 'from' };
  }
  if (now) return flightFrom(now.pose, now.look, previewEnd, face, 'to');
  if (!card) return null;
  return { from: { rect: card.rect, ...card.look }, to: previewEnd, face, panel: 'to' };
}
