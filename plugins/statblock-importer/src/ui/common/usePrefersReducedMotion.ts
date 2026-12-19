import { useSyncExternalStore } from 'react';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function follow(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

const reducedNow = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_MOTION).matches;

/** Whether reduced motion is asked for in the window `element` is in, now. */
export function reducedMotionIn(element: Element): boolean {
  const win = element.ownerDocument.defaultView;
  return typeof win?.matchMedia === 'function' && win.matchMedia(REDUCED_MOTION).matches;
}

/**
 * Whether reduced motion is asked for, following the setting while the component stays mounted. framer-motion's
 * `useReducedMotion` reads it once, at mount: a panel kept mounted, stashed and shown again, would go on moving.
 */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(follow, reducedNow);
}
