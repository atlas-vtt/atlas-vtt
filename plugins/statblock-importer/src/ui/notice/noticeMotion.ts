import { animate, type AnimationOptions } from 'framer-motion';
import { EASE_OUT_CONTROL_POINTS } from '../kit/motion';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';

/**
 * How Atlas's notices come and go (Atlas's `noticeMotion.ts`), so the importer's beside them move alike: they drop in
 * from above as they grow out of the top-right corner, settle with a touch of spring, and lift away while the notices
 * below close up. Reduced motion only fades them.
 */
const ENTER_FROM = 'translateY(-16px) scale(0.94)';
/** Spelled out: Motion reads `none` as a transform of zeros and shrinks the notice to nothing. */
const AT_REST = 'translateY(0px) scale(1)';
const ENTER: AnimationOptions = { type: 'spring', duration: 0.42, bounce: 0.16 };
const LEAVE_TO = 'translateY(-8px) scale(0.96)';
const LEAVE: AnimationOptions = { duration: 0.16, ease: [...EASE_OUT_CONTROL_POINTS] };
const CLOSE_UP: AnimationOptions = { type: 'spring', duration: 0.32, bounce: 0, delay: 0.08 };
const FADE: AnimationOptions = { duration: 0.12 };
/** Holds the notice where its entrance starts until Motion runs it. */
export const ENTERING_CLASS = 'asi-notice-entering';
export const LEAVING_CLASS = 'asi-notice--leaving';

/** Brings `el` in, now. */
export function enter(el: HTMLElement): void {
  const reduce = reducedMotionIn(el);
  el.classList.add(ENTERING_CLASS);
  void animate(el, { opacity: [0, 1], transform: reduce ? AT_REST : [ENTER_FROM, AT_REST] }, reduce ? FADE : ENTER);
}

/** Takes `el` away, the notices below closing up, and calls `gone` once it is. */
export function leave(el: HTMLElement, gone: () => void): void {
  el.classList.add(LEAVING_CLASS);
  if (reducedMotionIn(el)) {
    // Ended by its own callback: Motion makes no animation of a value that does not change, and waiting on one throws.
    void animate(el, { opacity: 0 }, { ...FADE, onComplete: gone });
    return;
  }
  void animate(el, { opacity: 0, transform: LEAVE_TO }, LEAVE);
  const closed = -(el.offsetHeight + (parseFloat(el.ownerDocument.defaultView?.getComputedStyle(el).marginBottom ?? '') || 0));
  void animate(el, { marginTop: `${closed}px` }, { ...CLOSE_UP, onComplete: gone });
}
