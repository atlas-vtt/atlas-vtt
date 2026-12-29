import { useEffect } from 'react';
import { depthLean } from '../tokenLooks/portraitDepth';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const SETTLING = 'atlas-token-portrait--depth-settling';
const EDITING = '.atlas-dragging, .atlas-over-arc, .atlas-eraser';

function setLean(portrait: HTMLElement, x: number, y: number, magnitude: number): void {
  portrait.style.setProperty('--atlas-depth-x', String(x));
  portrait.style.setProperty('--atlas-depth-y', String(y));
  portrait.style.setProperty('--atlas-depth-mag', String(magnitude));
}

function clearLean(portrait: HTMLElement, settle: boolean): void {
  portrait.classList.toggle(SETTLING, settle);
  setLean(portrait, 0, 0, 0);
}

/**
 * Tracks a pointer over a card and writes the depth lean custom properties onto its portrait in one rAF,
 * with zero React renders. Skips touch, reduced motion, drags, overflow handles and the eraser.
 */
export function useCardDepthLean(portrait: HTMLElement | null, enabled: boolean): void {
  useEffect(() => {
    if (!portrait) return undefined;
    if (!enabled) {
      clearLean(portrait, false);
      return undefined;
    }
    const surface = portrait.closest<HTMLElement>('.atlas-token-card') ?? portrait.parentElement;
    if (!surface) return undefined;
    const well = portrait.closest<HTMLElement>('.atlas-token-card__art') ?? surface;
    const reduced = portrait.ownerDocument.defaultView?.matchMedia(REDUCED_MOTION) ?? null;

    let raf = 0;
    let leaning = false;
    let pending: { x: number; y: number } | null = null;

    const cancel = (): void => {
      if (!raf) return;
      window.cancelAnimationFrame(raf);
      raf = 0;
      pending = null;
    };

    const reset = (settle: boolean): void => {
      cancel();
      const shouldSettle = settle && leaning;
      if (leaning || !settle) {
        clearLean(portrait, shouldSettle);
        leaning = false;
      }
    };

    const apply = (): void => {
      raf = 0;
      const point = pending;
      pending = null;
      if (!point) return;
      if (reduced?.matches || surface.querySelector(EDITING)) {
        reset(false);
        return;
      }
      const box = well.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const half = Math.max(box.width, box.height) / 2;
      const { x, y, magnitude } = depthLean(
        (point.x - (box.left + box.width / 2)) / half,
        (point.y - (box.top + box.height / 2)) / half,
      );
      portrait.classList.remove(SETTLING);
      setLean(portrait, x, y, magnitude);
      leaning = true;
    };

    const onMove = (event: PointerEvent): void => {
      if (event.pointerType === 'touch' || reduced?.matches) return;
      if (event.buttons !== 0 || surface.querySelector(EDITING)) {
        reset(false);
        return;
      }
      pending = { x: event.clientX, y: event.clientY };
      if (!raf) raf = window.requestAnimationFrame(apply);
    };

    const onDown = (event: PointerEvent): void => {
      if (event.pointerType === 'touch') return;
      reset(false);
    };

    const onLeave = (): void => reset(true);
    const onMotionChange = (): void => { if (reduced?.matches) reset(false); };
    const onTransitionEnd = (): void => { if (!leaning) portrait.classList.remove(SETTLING); };

    // Capture pointerdown so drag start on the art image snaps lean to 0 before it stops propagation.
    surface.addEventListener('pointerdown', onDown, true);
    surface.addEventListener('pointermove', onMove);
    surface.addEventListener('pointerleave', onLeave);
    portrait.addEventListener('transitionend', onTransitionEnd);
    reduced?.addEventListener('change', onMotionChange);

    return () => {
      surface.removeEventListener('pointerdown', onDown, true);
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerleave', onLeave);
      portrait.removeEventListener('transitionend', onTransitionEnd);
      reduced?.removeEventListener('change', onMotionChange);
      cancel();
      clearLean(portrait, false);
    };
  }, [portrait, enabled]);
}
