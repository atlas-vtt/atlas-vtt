import React, { useLayoutEffect, useRef } from 'react';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import { ASIDE_MS, HAND_OVER_MS, LIFT, liftFrames, STILL_MS, type Box } from './liftFrames';
import { letGo, type LiftPictures } from './liftPictures';

/** A figure about to leave its page. */
export interface LiftPlan {
  readonly id: string;
  readonly pictures: LiftPictures;
  /** Its outline, in page points. */
  readonly outline: string;
  /** Where the token's square stands in the window. */
  readonly square: Box;
  /** The panel's corner in the window, which the lift is laid out from. */
  readonly origin: { readonly left: number; readonly top: number };
}

interface LiftProps {
  readonly plan: LiftPlan;
  /** Where it lands, asked for as it leaves; `null` where nothing of the list shows, and it fades where it stands. */
  readonly target: (id: string) => { readonly box: Box; readonly ring: boolean } | null;
  /** The show is put aside: the pages move, or are drawn on. */
  readonly aside: boolean;
  /** It leaves the page, whose dim goes. */
  readonly onLeave: () => void;
  /** It stands in its ring: the row shows its own picture. */
  readonly onLand: () => void;
  readonly onDone: () => void;
}

function Picture({ of, className }: { readonly of: ImageBitmap; readonly className: string }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || of.width === 0) return undefined;
    element.width = of.width;
    element.height = of.height;
    // Zero-copy GPU transfer avoids a second full-frame 2D draw on the main thread right before the lift begins.
    const renderer = element.getContext('bitmaprenderer');
    if (renderer) renderer.transferFromImageBitmap(of);
    else element.getContext('2d')?.drawImage(of, 0, 0);
    return () => {
      element.width = 0;
    };
  }, [of]);
  return <canvas ref={canvas} className={className} />;
}

/**
 * The moment a figure leaves the page: a light runs once along its outline, it lifts off, and flies into its ring in the
 * token list, moved by the compositor alone. With reduced motion only its outline shows on the page, for a moment.
 */
export function Lift({ plan, target, aside, onLeave, onLand, onDone }: LiftProps): React.JSX.Element {
  const { pictures, outline, square, origin, id } = plan;
  const { box, part } = pictures;
  const root = useRef<HTMLDivElement>(null);
  // The latest of each, for a show that began at an earlier render.
  const told = useRef({ onLeave, onLand, onDone, target });
  told.current = { onLeave, onLand, onDone, target };

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const find = (part: string): HTMLElement | null => element.querySelector<HTMLElement>(`.asi-cut-lift__${part}`);
    const playing: Animation[] = [];
    const play = (part: string, frames: Keyframe[], options: KeyframeAnimationOptions): void => {
      const moved = find(part);
      if (moved) playing.push(moved.animate(frames, { fill: 'both', easing: 'linear', ...options }));
    };
    // On the animations' own clock, so what follows them comes with them.
    const after = (duration: number, run: () => void): void => {
      const clock = element.animate(null, { duration });
      clock.onfinish = run;
      playing.push(clock);
    };
    if (reducedMotionIn(element)) {
      play('line', [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: STILL_MS });
      told.current.onLeave();
      told.current.onLand();
      after(STILL_MS, () => told.current.onDone());
    } else {
      const to = told.current.target(id);
      const { across, down, size, rest, shadow } = liftFrames(square, to?.box ?? square);
      const duration = LIFT.lands;
      play('line', [{ opacity: 0, offset: 0 }, { opacity: 0.4, offset: 0.3 }, { opacity: 0.4, offset: 0.7 }, { opacity: 0, offset: 1 }], { duration: LIFT.lit + 60 });
      play('sweep', [{ transform: 'rotate(-90deg)' }, { transform: 'rotate(420deg)' }], { duration: LIFT.lit, easing: 'cubic-bezier(0.35, 0, 0.4, 1)' });
      play('sweep-in', [{ transform: 'rotate(90deg)' }, { transform: 'rotate(-420deg)' }], { duration: LIFT.lit, easing: 'cubic-bezier(0.35, 0, 0.4, 1)' });
      play('light', [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: LIFT.lit });
      play('across', across, { duration });
      play('down', down, { duration });
      play('size', size, { duration });
      play('rest', rest, { duration });
      play('shadow', shadow, { duration });
      // With no ring to land in it goes as it arrives: into the button of the closed list, or where it stands.
      if (!to?.ring) play('size-in', [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.8 }, { opacity: 0, offset: 1 }], { duration });
      after(LIFT.leaves, () => told.current.onLeave());
      after(duration, () => told.current.onLand());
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

  const middle = { x: square.left + square.width / 2 - box.left, y: square.top + square.height / 2 - box.top };
  const reach = Math.ceil(Math.hypot(Math.max(middle.x, box.width - middle.x), Math.max(middle.y, box.height - middle.y)));
  const px = (value: number): string => `${value}px`;
  const viewBox = `${part[0]} ${part[1]} ${part[2] - part[0]} ${part[3] - part[1]}`;
  const placeIn = { left: px(reach - middle.x), top: px(reach - middle.y), width: px(box.width), height: px(box.height) };
  return (
    <div ref={root} className="asi-cut-lift" aria-hidden="true" style={{ left: px(box.left - origin.left), top: px(box.top - origin.top), width: px(box.width), height: px(box.height) }}>
      <div className="asi-cut-lift__across">
        <div className="asi-cut-lift__down">
          <div className="asi-cut-lift__size" style={{ transformOrigin: `${px(middle.x)} ${px(middle.y)}` }}>
            <div className="asi-cut-lift__size-in">
              <Picture of={pictures.shadow} className="asi-cut-lift__shadow" />
              <Picture of={pictures.rest} className="asi-cut-lift__rest" />
              <Picture of={pictures.token} className="asi-cut-lift__token" />
              <svg className="asi-cut-lift__line" viewBox={viewBox} preserveAspectRatio="none"><path className="asi-cut-line asi-cut-line--shade" d={outline} /><path className="asi-cut-line" d={outline} /></svg>
              <div className="asi-cut-lift__light">
                <div className="asi-cut-lift__sweep" style={{ left: px(middle.x - reach), top: px(middle.y - reach), width: px(reach * 2), height: px(reach * 2) }}>
                  <div className="asi-cut-lift__sweep-in">
                    <svg style={placeIn} viewBox={viewBox} preserveAspectRatio="none"><path className="asi-cut-line asi-cut-line--glow" d={outline} /><path className="asi-cut-line asi-cut-line--run" d={outline} /></svg>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
