import type { Rect } from '../../geometry/rect';
import type { Highlight, ReaderPage } from '../../read/readerTypes';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import { MOTION_EASE_OUT, MOTION_FAST_MS } from '../kit/motion';
import type { PageSelection } from './readerFocus';

export type PopoverPlacement = 'below' | 'above';

export const POPOVER_ENTER_MS = 180;
export const POPOVER_EXIT_MS = 130;
export const POPOVER_REDUCED_MS = MOTION_FAST_MS;

const ENTER_OFFSET_PX = 5;
const EXIT_OFFSET_PX = 3;
const ENTER_SCALE = 0.96;
const EXIT_SCALE = 0.97;
const AT_REST_TRANSFORM = 'translateY(0px) scale(1)';

export interface PopoverMotionFrom {
  readonly opacity: number;
  readonly transform: string;
}

/** Keyframes for entering a reader popover; `above` mirrors `below` vertically. */
export function popoverEnterFrames(placement: PopoverPlacement, reduced: boolean): Keyframe[] {
  if (reduced) return [{ opacity: 0 }, { opacity: 1 }];
  const y = placement === 'below' ? -ENTER_OFFSET_PX : ENTER_OFFSET_PX;
  return [
    { opacity: 0, transform: `translateY(${y}px) scale(${ENTER_SCALE})` },
    { opacity: 1, transform: AT_REST_TRANSFORM },
  ];
}

/** Keyframes for exiting a reader popover from its current visual state back toward its text anchor. */
export function popoverExitFrames(placement: PopoverPlacement, reduced: boolean, from?: PopoverMotionFrom): Keyframe[] {
  const opacity = from && Number.isFinite(from.opacity) ? from.opacity : 1;
  if (reduced) return [{ opacity }, { opacity: 0 }];
  const transform = from?.transform && from.transform !== 'none' ? from.transform : AT_REST_TRANSFORM;
  const y = placement === 'below' ? -EXIT_OFFSET_PX : EXIT_OFFSET_PX;
  return [
    { opacity, transform },
    { opacity: 0, transform: `translateY(${y}px) scale(${EXIT_SCALE})` },
  ];
}

/** Starts the compositor enter animation on `surface`, or returns `null` when WAAPI is unavailable (jsdom). */
export function animatePopoverEnter(surface: HTMLElement, placement: PopoverPlacement): Animation | null {
  if (typeof surface.animate !== 'function') return null;
  const reduced = reducedMotionIn(surface);
  return surface.animate(popoverEnterFrames(placement, reduced), {
    duration: reduced ? POPOVER_REDUCED_MS : POPOVER_ENTER_MS,
    easing: MOTION_EASE_OUT,
    fill: 'backwards',
  });
}

/**
 * Starts the compositor exit animation on `surface`, seamlessly reversing from any in-flight `running` enter animation,
 * and invokes `onDone` once complete (immediately when WAAPI is unavailable).
 */
export function animatePopoverExit(
  surface: HTMLElement,
  placement: PopoverPlacement,
  running: Animation | null,
  onDone: () => void,
): Animation | null {
  if (typeof surface.animate !== 'function') {
    running?.cancel();
    onDone();
    return null;
  }
  const style = surface.ownerDocument.defaultView?.getComputedStyle(surface);
  const currentOpacity = style ? Number.parseFloat(style.opacity) : 1;
  const currentTransform = style?.transform ?? 'none';
  running?.cancel();
  const reduced = reducedMotionIn(surface);
  const animation = surface.animate(
    popoverExitFrames(placement, reduced, {
      opacity: Number.isFinite(currentOpacity) ? currentOpacity : 1,
      transform: currentTransform,
    }),
    {
      duration: reduced ? POPOVER_REDUCED_MS : POPOVER_EXIT_MS,
      easing: MOTION_EASE_OUT,
      fill: 'forwards',
    },
  );
  let finished = false;
  animation.onfinish = () => {
    if (finished) return;
    finished = true;
    onDone();
  };
  return animation;
}

export type PagePopover =
  | { readonly kind: 'selection'; readonly selection: PageSelection }
  | { readonly kind: 'highlight'; readonly highlight: Highlight };

export interface PopoverEntry {
  readonly key: number;
  readonly target: PagePopover;
  readonly data: ReaderPage;
}

export interface PopoverLayerState {
  readonly page: number;
  readonly seq: number;
  readonly active: PopoverEntry | null;
  readonly exiting: readonly PopoverEntry[];
}

export function sameRects(a: readonly Rect[], b: readonly Rect[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ra = a[i];
    const rb = b[i];
    if (!ra || !rb || ra[0] !== rb[0] || ra[1] !== rb[1] || ra[2] !== rb[2] || ra[3] !== rb[3]) return false;
  }
  return true;
}

function sameIdentity(prev: PagePopover, next: PagePopover): boolean {
  if (prev.kind === 'highlight' && next.kind === 'highlight') return prev.highlight.id === next.highlight.id;
  if (prev.kind === 'selection' && next.kind === 'selection') return sameRects(prev.selection.rects, next.selection.rects);
  // Picking a colour in SelectionPopover creates a highlight on the same rects: keep one shell mounted in place.
  if (prev.kind === 'selection' && next.kind === 'highlight') return sameRects(prev.selection.rects, next.highlight.rects);
  return false;
}

function sameValue(prev: PagePopover, next: PagePopover): boolean {
  if (prev.kind === 'selection' && next.kind === 'selection') return prev.selection === next.selection;
  if (prev.kind === 'highlight' && next.kind === 'highlight') return prev.highlight === next.highlight;
  return false;
}

function withoutHighlight(entries: readonly PopoverEntry[], target: PagePopover): readonly PopoverEntry[] {
  if (target.kind !== 'highlight') return entries;
  const id = target.highlight.id;
  return entries.some((entry) => entry.target.kind === 'highlight' && entry.target.highlight.id === id)
    ? entries.filter((entry) => entry.target.kind !== 'highlight' || entry.target.highlight.id !== id)
    : entries;
}

export function initialPopoverState(page: number, target: PagePopover | null, data: ReaderPage | null): PopoverLayerState {
  if (!target || !data) return { page, seq: 0, active: null, exiting: [] };
  return { page, seq: 1, active: { key: 1, target, data }, exiting: [] };
}

/**
 * Transitions the page's popover presence state cleanly on prop change: keeps one shell mounted for in-place updates
 * and Selection -> Highlight promotions, moves dismissed or replaced popovers into `exiting` to animate out, and drops
 * stale exiting entries when the page itself changes. Pure.
 */
export function transitionPopoverState(
  state: PopoverLayerState,
  page: number,
  target: PagePopover | null,
  data: ReaderPage | null,
): PopoverLayerState {
  const next = target && data ? { target, data } : null;
  if (state.page !== page) {
    if (!next) return state.active === null && state.exiting.length === 0 ? { ...state, page } : { page, seq: state.seq, active: null, exiting: [] };
    const key = state.seq + 1;
    return { page, seq: key, active: { key, ...next }, exiting: [] };
  }
  const prev = state.active;
  if (!prev && !next) return state;
  if (prev && !next) {
    return { page, seq: state.seq, active: null, exiting: [...state.exiting, prev] };
  }
  if (!prev && next) {
    const key = state.seq + 1;
    return { page, seq: key, active: { key, ...next }, exiting: withoutHighlight(state.exiting, next.target) };
  }
  if (prev && next) {
    if (sameIdentity(prev.target, next.target)) {
      if (sameValue(prev.target, next.target) && prev.data === next.data) return state;
      return { ...state, active: { key: prev.key, ...next } };
    }
    const key = state.seq + 1;
    return {
      page,
      seq: key,
      active: { key, ...next },
      exiting: [...withoutHighlight(state.exiting, next.target), prev],
    };
  }
  return state;
}

export function removeExitingPopover(state: PopoverLayerState, key: number): PopoverLayerState {
  if (!state.exiting.some((entry) => entry.key === key)) return state;
  return { ...state, exiting: state.exiting.filter((entry) => entry.key !== key) };
}
