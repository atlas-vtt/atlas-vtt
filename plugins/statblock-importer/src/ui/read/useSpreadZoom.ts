import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SpreadGlide, type GlideHost, type SpreadFrame } from './spreadGlide';
import { clampStart, middleStart, MIN_ZOOM, wheelDoublings, wheelPixels } from './spreadZoom';
import type { PageViewAction } from './pageView';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Moves a spread for a tool on its pages: places are points of the view, in CSS pixels from its top left corner. */
export interface SpreadMover {
  readonly panBy: (x: number, y: number) => void;
  readonly zoomBy: (doublings: number, at: { readonly x: number; readonly y: number }) => void;
  /** Glides until `box`, a box on the screen, stands `factor` times as large in the middle of the view below `top` pixels of it; the way back to how the spread stood. */
  readonly showBox: (box: DOMRect, factor: number, top?: number) => () => void;
}

export interface SpreadPan {
  readonly mover: SpreadMover;
  /** A press on an empty part of the spread: a zoomed spread follows the drag. */
  readonly start: (event: React.PointerEvent<HTMLElement>) => void;
  readonly panning: boolean;
  readonly handlers: Pick<React.DOMAttributes<HTMLDivElement>, 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'>;
}

interface ViewMetrics {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  scrollLeft: number;
  scrollTop: number;
}

interface HostWithCache extends GlideHost {
  readonly rect: () => ViewMetrics;
  readonly prime: () => ViewMetrics;
  readonly invalidate: () => void;
  readonly syncScroll: () => void;
}

/** The glide's way into the view (`view`) and the pages' layer it scales (`layer`), laid out at `laid`. */
function glideHost(
  view: React.RefObject<HTMLDivElement | null>,
  layer: React.RefObject<HTMLDivElement | null>,
  laid: React.RefObject<{ base: Size; zoom: number }>,
  dispatch: React.Dispatch<PageViewAction>,
  onGoalRef: React.RefObject<((zoom: number | null) => void) | undefined>,
): HostWithCache {
  const win = (): Window | null => view.current?.ownerDocument.defaultView ?? null;
  let gliding = false;
  let cached: ViewMetrics | null = null;
  const readRect = (cache = false): ViewMetrics => {
    const element = view.current;
    if (!element) return { left: 0, top: 0, width: 0, height: 0, scrollLeft: 0, scrollTop: 0 };
    if (cached && (gliding || cache)) return cached;
    const bounds = element.getBoundingClientRect();
    const metrics: ViewMetrics = {
      left: bounds.left,
      top: bounds.top,
      width: element.clientWidth,
      height: element.clientHeight,
      scrollLeft: element.scrollLeft,
      scrollTop: element.scrollTop,
    };
    if (gliding || cache) cached = metrics;
    return metrics;
  };
  return {
    rect: () => readRect(false),
    prime: () => readRect(true),
    invalidate: (): void => {
      cached = null;
    },
    syncScroll: (): void => {
      const element = view.current;
      if (cached && element) {
        cached.scrollLeft = element.scrollLeft;
        cached.scrollTop = element.scrollTop;
      }
    },
    zoom: () => laid.current.zoom,
    frame: (): SpreadFrame => {
      const metrics = readRect(cached !== null);
      const { base, zoom } = laid.current;
      const size = { x: metrics.width, y: metrics.height };
      return {
        view: size,
        base: { x: base.width, y: base.height },
        zoom,
        start: { x: clampStart(-metrics.scrollLeft, size.x, base.width * zoom), y: clampStart(-metrics.scrollTop, size.y, base.height * zoom) },
      };
    },
    show: (transform) => {
      const element = layer.current;
      if (!element) return;
      element.style.transform = transform ? `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})` : '';
      const nextGliding = transform !== null;
      if (!nextGliding) cached = null;
      if (nextGliding !== gliding) {
        gliding = nextGliding;
        element.style.willChange = gliding ? 'transform' : '';
        // The view clips the pages while they glide, even from or to the size that fits (`_book-float.scss`).
        view.current?.toggleAttribute('data-gliding', gliding);
      }
    },
    commit: (zoom) => dispatch({ type: 'zoom', zoom }),
    scrollTo: (start) => {
      const element = view.current;
      if (!element) return;
      const left = Math.max(0, -start.x);
      const top = Math.max(0, -start.y);
      element.scrollLeft = left;
      element.scrollTop = top;
      if (cached) {
        cached.scrollLeft = element.scrollLeft;
        cached.scrollTop = element.scrollTop;
      }
    },
    reducedMotion: () => (view.current ? reducedMotionIn(view.current) : true),
    requestFrame: (callback) => win()?.requestAnimationFrame(callback) ?? 0,
    cancelFrame: (id) => win()?.cancelAnimationFrame(id),
    onGoal: (zoom) => onGoalRef.current?.(zoom),
  };
}

/**
 * The spread zoomed and panned in its view (`view`), its content `base` CSS pixels at zoom 1: the
 * wheel with Ctrl or Cmd (a trackpad's pinch sends that) and the zoom buttons glide around the
 * pointer or the middle by scaling the pages' layer (`layer`), and lay the zoom out once there. The
 * wheel alone pans a zoomed spread, and so does a drag on its empty parts. When the spread's room
 * changes, the middle of the view stays where it was.
 */
export function useSpreadZoom(
  view: React.RefObject<HTMLDivElement | null>,
  layer: React.RefObject<HTMLDivElement | null>,
  base: Size,
  room: Size,
  zoom: number,
  dispatch: React.Dispatch<PageViewAction>,
  onGoal?: (zoom: number | null) => void,
): SpreadPan {
  const committed = useRef({ base, zoom });
  const onGoalRef = useRef(onGoal);
  onGoalRef.current = onGoal;
  // The spread as it was laid out or scrolled last, before it is laid out again.
  const before = useRef<SpreadFrame | null>(null);
  // The view, the layer and `dispatch` are the same for the spread's life.
  const [host] = useState(() => glideHost(view, layer, committed, dispatch, onGoalRef));
  const [glide] = useState(() => new SpreadGlide(host));
  const pan = useRef<{ x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);

  useLayoutEffect(() => {
    if (!view.current || base.width <= 0) return;
    host.invalidate();
    const was = before.current;
    committed.current = { base: { width: base.width, height: base.height }, zoom };
    // At zoom 1 on initial mount the spread has not scrolled and its viewport is `room`, avoiding a synchronous forced layout.
    if (!was && zoom <= MIN_ZOOM && room.width > 0 && room.height > 0) {
      before.current = {
        view: { x: room.width, y: room.height },
        base: { x: base.width, y: base.height },
        zoom,
        start: { x: clampStart(0, room.width, base.width), y: clampStart(0, room.height, base.height) },
      };
      return;
    }
    host.prime();
    const now = host.frame();
    // The fit follows the room: a new base is a new room, a new zoom alone is the glide's.
    if (was && (was.base.x !== now.base.x || was.base.y !== now.base.y)) {
      glide.reset();
      host.scrollTo({
        x: middleStart(was.start.x, was.view.x, was.base.x * was.zoom, now.view.x, now.base.x * zoom),
        y: middleStart(was.start.y, was.view.y, was.base.y * was.zoom, now.view.y, now.base.y * zoom),
      });
    } else if (was && was.zoom !== zoom) glide.laidOut(was);
    before.current = host.frame();
    if (!view.current.hasAttribute('data-gliding')) host.invalidate();
  }, [view, host, glide, base.width, base.height, room.width, room.height, zoom]);

  useEffect(() => {
    const element = view.current;
    if (!element) return undefined;
    const scrolled = (): void => {
      host.syncScroll();
      const prev = before.current;
      if (!prev) return;
      const { base: b, zoom: z } = committed.current;
      before.current = {
        view: prev.view,
        base: { x: b.width, y: b.height },
        zoom: z,
        start: {
          x: clampStart(-element.scrollLeft, prev.view.x, b.width * z),
          y: clampStart(-element.scrollTop, prev.view.y, b.height * z),
        },
      };
    };
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        const bounds = host.prime();
        glide.zoomBy(wheelDoublings(wheelPixels(event.deltaY, event.deltaMode, bounds.height)), { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
        return;
      }
      if (glide.zoom <= MIN_ZOOM) return;
      event.preventDefault();
      event.stopPropagation();
      const pageW = event.deltaMode === 2 ? element.clientWidth : 0;
      const pageH = event.deltaMode === 2 ? element.clientHeight : 0;
      const dx = wheelPixels(event.deltaX, event.deltaMode, pageW);
      const dy = wheelPixels(event.deltaY, event.deltaMode, pageH);
      // Shift turns a mouse's wheel sideways.
      const sideways = event.shiftKey && dx === 0;
      panBy(element, glide, sideways ? dy : dx, sideways ? 0 : dy);
    };
    element.addEventListener('scroll', scrolled, { passive: true });
    element.addEventListener('wheel', wheel, { passive: false });
    return () => {
      element.removeEventListener('scroll', scrolled);
      element.removeEventListener('wheel', wheel);
    };
  }, [view, host, glide]);
  useEffect(() => () => glide.dispose(), [glide]);

  const [mover] = useState((): SpreadMover => ({
    panBy: (x, y) => {
      if (view.current) panBy(view.current, glide, x, y);
    },
    zoomBy: (doublings, at) => glide.zoomBy(doublings, at),
    showBox: (box, factor, below = 0) => {
      const { left, top } = host.rect();
      const before = glide.place();
      const { zoom, start } = host.frame();
      glide.show(zoom * factor, { x: ((box.left + box.right) / 2 - left - start.x) / zoom, y: ((box.top + box.bottom) / 2 - top - start.y) / zoom - below / 2 / (zoom * factor) });
      return () => glide.show(before.zoom, before.at);
    },
  }));

  const stop = (): void => {
    if (!pan.current) return;
    pan.current = null;
    setPanning(false);
  };
  return {
    mover,
    start: (event) => {
      const element = view.current;
      if (!element || glide.zoom <= MIN_ZOOM || event.button !== 0) return;
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      pan.current = { x: event.clientX, y: event.clientY };
      setPanning(true);
    },
    panning,
    handlers: {
      onPointerMove: (event) => {
        const element = view.current;
        const from = pan.current;
        if (!element || !from) return;
        panBy(element, glide, from.x - event.clientX, from.y - event.clientY);
        pan.current = { x: event.clientX, y: event.clientY };
      },
      onPointerUp: stop,
      onPointerCancel: stop,
    },
  };
}

/** Pans what is shown: the glide's pages while it glides, else the view. */
function panBy(element: HTMLElement, glide: SpreadGlide, x: number, y: number): void {
  if (glide.panBy(x, y)) return;
  element.scrollLeft += x;
  element.scrollTop += y;
}
