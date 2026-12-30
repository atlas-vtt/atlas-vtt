/**
 * How a figure leaves its page for the token list, as Web Animations frames, all of them of `transform` and `opacity`:
 * a light runs once along its outline, it lifts, and flies on a bow into the middle of its ring, where what reaches past
 * the token's circle has faded and it is as small as the row shows it. Pure.
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Milliseconds from the figure being known: the light has run by `lit`, the figure is up by `leaves`, and in its ring at `lands`. */
export const LIFT = { lit: 400, lifts: 240, leaves: 400, lands: 740 } as const;
/** How long the row takes to show its own picture under the figure that landed. */
export const HAND_OVER_MS = 120;
/** A show put aside goes this quickly. */
export const ASIDE_MS = 90;
/** Without motion: how long the outline shows on the page. */
export const STILL_MS = 1100;

/** How much larger the figure is once lifted, and how far up it has gone, in CSS pixels. */
const RAISED = 1.04;
const RISE = 6;

const middle = ({ left, top, width, height }: Box): { readonly x: number; readonly y: number } => ({ x: left + width / 2, y: top + height / 2 });

export interface LiftFrames {
  readonly across: Keyframe[];
  readonly down: Keyframe[];
  readonly size: Keyframe[];
  readonly rest: Keyframe[];
  readonly shadow: Keyframe[];
}

/** The way of a figure whose square stands at `from` to the row's picture of it at `to`. */
export function liftFrames(from: Box, to: Box): LiftFrames {
  const [start, end] = [middle(from), middle(to)];
  const [up, leaves] = [LIFT.lifts / LIFT.lands, LIFT.leaves / LIFT.lands];
  const settle = 'cubic-bezier(0.23, 1, 0.32, 1)';
  return {
    // Slow to leave sideways and quick to rise or sink: the way between is a bow.
    across: [{ transform: 'translateX(0px)', offset: 0 }, { transform: 'translateX(0px)', offset: leaves, easing: 'cubic-bezier(0.55, 0, 0.25, 1)' }, { transform: `translateX(${end.x - start.x}px)`, offset: 1 }],
    down: [
      { transform: 'translateY(0px)', offset: 0 },
      { transform: 'translateY(0px)', offset: up, easing: settle },
      { transform: `translateY(${-RISE}px)`, offset: leaves, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
      { transform: `translateY(${end.y - start.y}px)`, offset: 1 },
    ],
    size: [
      { transform: 'scale(1)', offset: 0 },
      { transform: 'scale(1)', offset: up, easing: settle },
      { transform: `scale(${RAISED})`, offset: leaves, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' },
      { transform: `scale(${to.width / Math.max(1, from.width)})`, offset: 1 },
    ],
    rest: [{ opacity: 1, offset: 0 }, { opacity: 1, offset: leaves + (1 - leaves) * 0.35 }, { opacity: 0, offset: leaves + (1 - leaves) * 0.8 }, { opacity: 0, offset: 1 }],
    shadow: [{ opacity: 0, offset: 0 }, { opacity: 0, offset: up, easing: 'ease-out' }, { opacity: 1, offset: leaves }, { opacity: 1, offset: leaves + (1 - leaves) * 0.4 }, { opacity: 0, offset: 1 }],
  };
}
