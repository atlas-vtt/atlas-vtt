import React, { useLayoutEffect, useRef } from 'react';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import { ASIDE_MS, HAND_OVER_MS, LIFT, liftFrames, SETTLE_FRAMES, SETTLE_MS, STILL_MS, type Box } from './liftFrames';
import { letGo, ROOM, type LiftPictures } from './liftPictures';

/** A figure about to leave its page. */
export interface LiftPlan {
  readonly id: string;
  readonly pictures: LiftPictures;
  /** Where the token's square stands in the window. */
  readonly square: Box;
  /** The panel's corner in the window, which the lift is laid out from. */
  readonly origin: { readonly left: number; readonly top: number };
}

/** Where a figure lands. */
export interface LiftTarget {
  readonly box: Box;
  /** The token's ring in its row, which gives under it; `null` for the button of a closed list. */
  readonly ring: HTMLElement | null;
}

/** The edge glimmers all around while the light runs over it. */
const EDGE_FRAMES: Keyframe[] = [{ opacity: 0, offset: 0 }, { opacity: 0.3, offset: 0.3 }, { opacity: 0.45, offset: 0.75 }, { opacity: 0, offset: 1 }];
/** A band of light from under the feet to over the head, and the edge under it held still. */
const RUN_FRAMES: Keyframe[] = [{ transform: 'translateY(58%)' }, { transform: 'translateY(-52%)' }];
const RUN_IN_FRAMES: Keyframe[] = [{ transform: 'translateY(-58%)' }, { transform: 'translateY(52%)' }];
const RUN_EASING = 'cubic-bezier(0.4, 0.2, 0.6, 0.9)';

interface LiftProps {
  readonly plan: LiftPlan;
  /** Where it lands, asked for as it leaves; `null` where nothing of the list shows, and it fades where it stands. */
  readonly target: (id: string) => LiftTarget | null;
  /** The show is put aside: the pages move, or are drawn on. */
  readonly aside: boolean;
  /** It leaves the page, whose dim goes. */
  readonly onLeave: () => void;
  /** It stands in its ring: the row shows its own picture. */
  readonly onLand: () => void;
  readonly onDone: () => void;
}

/** Shows `of`, which it takes; with `copied` it leaves it for the next one that shows it. */
function Picture({ of, className, copied = false }: { readonly of: ImageBitmap; readonly className: string; readonly copied?: boolean }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || of.width === 0) return undefined;
    element.width = of.width;
    element.height = of.height;
    // Taken, not drawn again: nothing holds the page up as the lift begins.
    const renderer = copied ? null : element.getContext('bitmaprenderer');
    if (renderer) renderer.transferFromImageBitmap(of);
    else element.getContext('2d')?.drawImage(of, 0, 0);
    return () => {
      element.width = 0;
    };
  }, [of, copied]);
  return <canvas ref={canvas} className={className} />;
}

/**
 * The moment a figure leaves the page: light runs up its edge, it lifts off, flies, and comes down into its ring in the
 * token list, moved by the compositor alone. With reduced motion only its edge shows on the page, for a moment.
 */
export function Lift({ plan, target, aside, onLeave, onLand, onDone }: LiftProps): React.JSX.Element {
  const { pictures, square, origin, id } = plan;
  const { box } = pictures;
  const root = useRef<HTMLDivElement>(null);
  // The latest of each, for a show that began at an earlier render.
  const told = useRef({ onLeave, onLand, onDone, target });
  told.current = { onLeave, onLand, onDone, target };

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const playing: Animation[] = [];
    const play = (part: string, frames: Keyframe[], options: KeyframeAnimationOptions): void => {
      const moved = element.querySelector<HTMLElement>(`.asi-cut-lift__${part}`);
      if (moved) playing.push(moved.animate(frames, { fill: 'both', easing: 'linear', ...options }));
    };
    // On the animations' own clock, so what follows them comes with them.
    const after = (duration: number, run: () => void): void => {
      const clock = element.animate(null, { duration });
      clock.onfinish = run;
      playing.push(clock);
    };
    if (reducedMotionIn(element)) {
      play('edge', [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: STILL_MS });
      told.current.onLeave();
      told.current.onLand();
      after(STILL_MS, () => told.current.onDone());
    } else {
      const to = told.current.target(id);
      const { across, down, size, rest, hiddenToken, hiddenRest, contact, shadow } = liftFrames(square, to?.box ?? square);
      const duration = LIFT.lands;
      play('edge', EDGE_FRAMES, { duration: LIFT.lit + 60 });
      play('run', RUN_FRAMES, { duration: LIFT.lit, easing: RUN_EASING });
      play('run-in', RUN_IN_FRAMES, { duration: LIFT.lit, easing: RUN_EASING });
      play('across', across, { duration });
      play('down', down, { duration });
      play('size', size, { duration });
      play('rest', rest, { duration });
      play('hidden-token', hiddenToken, { duration });
      play('hidden-rest', hiddenRest, { duration });
      play('contact', contact, { duration });
      play('shadow', shadow, { duration });
      // With no ring to land in it goes as it arrives: into the button of the closed list, or where it stands.
      if (!to?.ring) play('size-in', [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.8 }, { opacity: 0, offset: 1 }], { duration });
      after(LIFT.leaves, () => told.current.onLeave());
      after(duration, () => {
        to?.ring?.animate(SETTLE_FRAMES, { duration: SETTLE_MS });
        told.current.onLand();
      });
      after(duration + (to?.ring ? HAND_OVER_MS : 0), () => told.current.onDone());
    }
    return () => {
      for (const each of playing) each.cancel();
      letGo(pictures);
    };
  }, [id, pictures, square]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!aside || !element) return undefined;
    told.current.onLeave();
    told.current.onLand();
    const fading = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ASIDE_MS, easing: 'ease-out', fill: 'forwards' });
    fading.onfinish = () => told.current.onDone();
    return () => fading.cancel();
  }, [aside]);

  const px = (value: number): string => `${value}px`;
  const { hidden } = pictures;
  return (
    <div ref={root} className="asi-cut-lift" aria-hidden="true" style={{ left: px(box.left - origin.left), top: px(box.top - origin.top), width: px(box.width), height: px(box.height), '--asi-cut-room': px(ROOM) } as React.CSSProperties}>
      <div className="asi-cut-lift__across">
        <div className="asi-cut-lift__down">
          <div className="asi-cut-lift__size" style={{ transformOrigin: `${px(square.left + square.width / 2 - box.left)} ${px(square.top + square.height / 2 - box.top)}` }}>
            <div className="asi-cut-lift__size-in">
              <Picture of={pictures.shadow} className="asi-cut-lift__shadow" />
              <Picture of={pictures.contact} className="asi-cut-lift__contact" />
              <Picture of={pictures.rest} className="asi-cut-lift__rest" />
              {hidden && <Picture of={hidden.rest} className="asi-cut-lift__hidden-rest" />}
              <Picture of={pictures.token} className="asi-cut-lift__token" />
              {hidden && <Picture of={hidden.token} className="asi-cut-lift__hidden-token" />}
              <Picture of={pictures.light} copied className="asi-cut-lift__edge" />
              <div className="asi-cut-lift__run"><div className="asi-cut-lift__run-in"><Picture of={pictures.light} className="asi-cut-lift__light" /></div></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
