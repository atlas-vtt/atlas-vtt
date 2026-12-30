import { reducedMotionIn } from '../../common/usePrefersReducedMotion';
import { EASE_CONTROL_POINTS, MOTION_EASE_OUT } from '../../kit/motion';

/**
 * How the strip goes from a list to one thing of it and back. The list gives way to the start and what was opened comes
 * from the end, a short way each, while its token flies between its place in the list and its place in what was opened:
 * one picture that carries the eye. Back is the same way in reverse. A press meanwhile turns it around from where it is.
 */

/** Quick to go and long to settle, as a sheet on a phone. */
const EASE_SETTLE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const MOVE_MS = 340;
/** What goes and what comes fade over each other, so the token they share never fades out of sight between them. */
const COME_MS = 200;
const GO_MS = 110;
const EASE_GO = `cubic-bezier(${EASE_CONTROL_POINTS.join(', ')})`;
/** How far a side stands off while it is away. */
const OFF_PX = 28;

export interface Side {
  readonly element: HTMLElement;
  /** Where it stands while it is away: the list towards the start, what is open towards the end. */
  readonly off: -1 | 1;
}

const playing = new WeakMap<Element, Animation[]>();
/** The token in flight between the two sides, by its list. */
const flights = new WeakMap<Element, Animation>();

const shift = (element: Element): number => {
  const { transform } = getComputedStyle(element);
  return transform === 'none' || transform === '' ? 0 : new DOMMatrixReadOnly(transform).m41;
};

/** Moves a side in or out from where it is now. */
function glide({ element, off }: Side, comes: boolean, still: boolean): Animation[] {
  const running = playing.get(element)?.some((each) => each.playState === 'running') ?? false;
  const now = getComputedStyle(element);
  const from = running ? { x: shift(element), opacity: Number(now.opacity) } : { x: comes ? off * OFF_PX : 0, opacity: comes ? 0 : 1 };
  for (const each of playing.get(element) ?? []) each.cancel();
  const fades = element.animate([{ opacity: from.opacity, visibility: 'visible' }, { opacity: comes ? 1 : 0, visibility: 'visible' }], { duration: comes ? COME_MS : GO_MS, easing: comes ? MOTION_EASE_OUT : EASE_GO, fill: 'both' });
  const moves = still ? [] : [element.animate([{ transform: `translateX(${from.x}px)` }, { transform: `translateX(${comes ? 0 : off * OFF_PX}px)` }], { duration: MOVE_MS, easing: EASE_SETTLE, fill: 'both' })];
  const all = [fades, ...moves];
  playing.set(element, all);
  return all;
}

const seen = (box: DOMRect, within: DOMRect): boolean => box.width > 0 && box.bottom > within.top && box.top < within.bottom;

/**
 * Flies `picture` from the box `from` to its own place. The side it lies on moves meanwhile, and its own place is
 * measured with that: it starts where the other picture is on the screen, and lands as the side does.
 */
function fly(picture: HTMLElement, from: DOMRect): Animation {
  const own = picture.getBoundingClientRect();
  const start = `translate(${from.left - own.left}px, ${from.top - own.top}px) scale(${from.width / own.width})`;
  return picture.animate([{ transformOrigin: '0 0', transform: start }, { transformOrigin: '0 0', transform: 'none' }], { duration: MOVE_MS, easing: EASE_SETTLE });
}

/** Atlas mounts its sheet a moment after the statblock opens: its token is looked for this many frames. */
const LOOK_FRAMES = 4;

export interface Turn {
  readonly list: HTMLElement;
  readonly one: HTMLElement;
  readonly opens: boolean;
  /** The token in the list and in what is open; `null` where it is not there. */
  readonly small: () => HTMLElement | null;
  readonly large: () => HTMLElement | null;
}

/** Plays the way in or back; `done` once it has settled. The function handed back lets go of it: the next turn goes on from where it is. */
export function playTurn({ list, one, opens, small, large }: Turn, done: () => void): () => void {
  if (typeof list.animate !== 'function') {
    done();
    return () => undefined;
  }
  const still = reducedMotionIn(list);
  const view = list.getBoundingClientRect();
  const [source, target] = opens ? [small, large] : [large, small];
  const from = still ? null : source()?.getBoundingClientRect() ?? null;
  // Measured as it flies, where this turns around one under way.
  flights.get(list)?.cancel();
  const moves = [...glide({ element: list, off: -1 }, !opens, still), ...glide({ element: one, off: 1 }, opens, still)];
  let frame = 0;
  const look = (left: number): void => {
    const picture = target();
    if (picture && from && seen(from, view)) {
      if (seen(picture.getBoundingClientRect(), view)) flights.set(list, fly(picture, from));
    } else if (from && left > 0) frame = list.win.requestAnimationFrame(() => look(left - 1));
  };
  look(LOOK_FRAMES);
  let live = true;
  void Promise.all(moves.map((each) => each.finished)).then(() => {
    if (!live) return;
    // At rest each side stands as the stylesheet has it.
    for (const each of moves) each.cancel();
    done();
  }, () => undefined);
  return () => {
    live = false;
    list.win.cancelAnimationFrame(frame);
  };
}
