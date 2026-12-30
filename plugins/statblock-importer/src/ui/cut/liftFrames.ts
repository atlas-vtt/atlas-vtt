/**
 * How a figure leaves its page for the token list, as Web Animations frames, all of them of `transform` and `opacity`:
 * light runs up its edge from its feet, it lifts, its shadow falling away under it, flies on a bow, and comes down into
 * its ring, where what reaches past the token's circle has faded and it is as small as the row shows it. Pure.
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Milliseconds from the figure being known: the light has run by `lit`, the figure is up by `leaves`, over its ring at `above`, and in it at `lands`. */
export const LIFT = { lit: 275, lifts: 135, leaves: 250, above: 485, lands: 545 } as const;
/** How long the row takes to show its own picture under the figure that landed. */
export const HAND_OVER_MS = 45;
/** The ring and its row give under the figure, and are still again. */
export const SETTLE_MS = 145;
/** A show put aside goes this quickly. */
export const ASIDE_MS = 90;
/** Without motion: how long the edge shows on the page. */
export const STILL_MS = 1100;

/** How much larger the figure is once lifted, and how far up it has gone, in CSS pixels. */
const RAISED = 1.055;
const RISE = 10;
/** How high over its ring it is before it comes down, in CSS pixels, and how much larger. */
const HELD = 7;
const NEARER = 1.13;

const OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
/** Faster and faster, as something falls. */
const FALL = 'cubic-bezier(0.55, 0, 1, 0.7)';

const middle = ({ left, top, width, height }: Box): { readonly x: number; readonly y: number } => ({ x: left + width / 2, y: top + height / 2 });
const at = (ms: number): number => ms / LIFT.lands;

export interface LiftFrames {
  readonly across: Keyframe[];
  readonly down: Keyframe[];
  readonly size: Keyframe[];
  readonly rest: Keyframe[];
  /** What the view cut off: it comes up as the figure lifts, and what of it is past the circle goes again. */
  readonly hiddenToken: Keyframe[];
  readonly hiddenRest: Keyframe[];
  readonly contact: Keyframe[];
  readonly shadow: Keyframe[];
}

/** The way of a figure whose square stands at `from` to the row's picture of it at `to`. */
export function liftFrames(from: Box, to: Box): LiftFrames {
  const [start, end] = [middle(from), middle(to)];
  const small = to.width / Math.max(1, from.width);
  const [lifts, leaves, above] = [at(LIFT.lifts), at(LIFT.leaves), at(LIFT.above)];
  const flight = (share: number): number => leaves + (above - leaves) * share;
  return {
    // Slow to leave sideways and quick to rise or sink: the way between is a bow.
    across: [{ transform: 'translateX(0px)', offset: 0 }, { transform: 'translateX(0px)', offset: leaves, easing: 'cubic-bezier(0.5, 0, 0.3, 1)' }, { transform: `translateX(${end.x - start.x}px)`, offset: above }, { transform: `translateX(${end.x - start.x}px)`, offset: 1 }],
    down: [
      { transform: 'translateY(0px)', offset: 0 },
      { transform: 'translateY(0px)', offset: lifts, easing: OUT },
      { transform: `translateY(${-RISE}px)`, offset: leaves, easing: 'cubic-bezier(0.3, 0, 0.25, 1)' },
      { transform: `translateY(${end.y - start.y - HELD}px)`, offset: above, easing: FALL },
      { transform: `translateY(${end.y - start.y}px)`, offset: 1 },
    ],
    size: [
      { transform: 'scale(1)', offset: 0 },
      { transform: 'scale(1)', offset: lifts, easing: OUT },
      { transform: `scale(${RAISED})`, offset: leaves, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' },
      { transform: `scale(${small * NEARER})`, offset: above, easing: FALL },
      { transform: `scale(${small})`, offset: 1 },
    ],
    rest: [{ opacity: 1, offset: 0 }, { opacity: 1, offset: flight(0.35) }, { opacity: 0, offset: flight(0.95) }, { opacity: 0, offset: 1 }],
    hiddenToken: [{ opacity: 0, offset: 0 }, { opacity: 0, offset: lifts }, { opacity: 1, offset: leaves }, { opacity: 1, offset: 1 }],
    hiddenRest: [{ opacity: 0, offset: 0 }, { opacity: 0, offset: lifts }, { opacity: 1, offset: leaves }, { opacity: 1, offset: flight(0.35) }, { opacity: 0, offset: flight(0.95) }, { opacity: 0, offset: 1 }],
    // The nearer it is to what lies under it, the closer and darker its shadow: one goes as it rises while the other comes.
    contact: [
      { opacity: 0, transform: 'translateY(2px)', offset: 0 },
      { opacity: 0, transform: 'translateY(2px)', offset: lifts },
      { opacity: 0.55, transform: 'translateY(5px)', offset: lifts + (leaves - lifts) * 0.35 },
      { opacity: 0.15, transform: 'translateY(12px)', offset: leaves },
      { opacity: 0, transform: 'translateY(14px)', offset: flight(0.3) },
      { opacity: 0, transform: 'translateY(14px)', offset: 1 },
    ],
    shadow: [
      { opacity: 0, transform: 'translateY(4px) scale(1)', offset: 0 },
      { opacity: 0, transform: 'translateY(4px) scale(1)', offset: lifts, easing: OUT },
      { opacity: 0.85, transform: 'translateY(30px) scale(1.05)', offset: leaves },
      { opacity: 0.65, transform: 'translateY(34px) scale(1.07)', offset: flight(0.45) },
      { opacity: 0.28, transform: 'translateY(22px) scale(1.02)', offset: above, easing: FALL },
      { opacity: 0, transform: 'translateY(0px) scale(0.94)', offset: 1 },
    ],
  };
}

/** The ring as the figure comes down into it: it gives a little under the weight, and is still. */
export const SETTLE_FRAMES: Keyframe[] = [
  { transform: 'scale(1)', offset: 0, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' },
  { transform: 'scale(0.955) translateY(1px)', offset: 0.3, easing: 'cubic-bezier(0.35, 0, 0.25, 1)' },
  { transform: 'scale(1)', offset: 1 },
];
