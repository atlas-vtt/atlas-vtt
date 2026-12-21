import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import {
  bookmarkRibbon,
  RIBBON_DROP_EASING,
  RIBBON_DROP_MS,
  RIBBON_RETRACT_EASING,
  RIBBON_RETRACT_MS,
  RIBBON_SHADOW,
  RIBBON_SHEEN,
  RIBBON_STOPS,
  ribbonSideOf,
} from '../../read/bookmarkRibbon';
import type { TurnSlot } from '../../read/pageTurn';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import { useBookSession } from '../panel/PanelContext';
import type { PageSize } from './placed';

/** An in-flight drop or retract animation on the ribbon, with its endpoints in percent of its own height. */
interface Running {
  readonly animation: Animation;
  readonly fromY: number;
  readonly toY: number;
}

const MIN_STEP_MS = 40;

function currentOffset(running: Running): number {
  const timing = running.animation.effect?.getComputedTiming?.();
  if (timing) {
    if (typeof timing.progress === 'number' && Number.isFinite(timing.progress)) {
      return running.fromY + (running.toY - running.fromY) * timing.progress;
    }
    return running.fromY;
  }
  return (running.fromY + running.toY) / 2;
}

function stopRunning(ref: React.RefObject<Running | null>): void {
  const active = ref.current;
  if (!active) return;
  ref.current = null;
  active.animation.onfinish = null;
  active.animation.cancel();
}

/**
 * The bookmark ribbon hanging from a bookmarked page's top edge near its outer corner. Shares one geometry and palette
 * with `paintBookmarkRibbon.ts`, scales with the page at every zoom, lets pointer events pass through, and animates
 * only when toggled on a visible page (never on arrival, never under reduced motion). Decoration only.
 */
export function BookmarkRibbon({ page, size, side = 'single' }: { page: number; size: PageSize; side?: TurnSlot | undefined }): React.JSX.Element | null {
  const job = useBookSession();
  const marked = useStore(job.reader.store, (record) => record.bookmarks?.includes(page) ?? false);
  const [trackedPage, setTrackedPage] = useState(page);
  const [shown, setShown] = useState(marked);
  if (trackedPage !== page) {
    setTrackedPage(page);
    setShown(marked);
  } else if (marked && !shown) {
    setShown(true);
  }

  const markRef = useRef<SVGSVGElement>(null);
  const prevRef = useRef({ page, marked });
  const runningRef = useRef<Running | null>(null);
  const id = useId();
  const corner = ribbonSideOf(side);
  const ribbon = useMemo(() => bookmarkRibbon(size, corner), [size.width, size.height, corner]);

  useEffect(() => () => stopRunning(runningRef), []);

  useLayoutEffect(() => {
    const prev = prevRef.current;
    prevRef.current = { page, marked };
    if (prev.page !== page) {
      stopRunning(runningRef);
      return;
    }
    if (prev.marked === marked) return;

    const element = markRef.current;
    if (!element || typeof element.animate !== 'function' || reducedMotionIn(element)) {
      stopRunning(runningRef);
      if (!marked) setShown(false);
      return;
    }

    const fromY = runningRef.current ? currentOffset(runningRef.current) : marked ? -100 : 0;
    const toY = marked ? 0 : -100;
    stopRunning(runningRef);

    const distance = Math.abs(toY - fromY);
    if (distance < 0.5) {
      if (!marked) setShown(false);
      return;
    }
    const baseMs = marked ? RIBBON_DROP_MS : RIBBON_RETRACT_MS;
    const duration = Math.max(MIN_STEP_MS, Math.round(baseMs * (distance / 100)));
    const animation = element.animate(
      [{ transform: `translateY(${fromY}%)` }, { transform: `translateY(${toY}%)` }],
      { duration, easing: marked ? RIBBON_DROP_EASING : RIBBON_RETRACT_EASING, fill: 'both' },
    );
    const active: Running = { animation, fromY, toY };
    runningRef.current = active;
    animation.onfinish = () => {
      if (runningRef.current !== active) return;
      runningRef.current = null;
      if (marked) {
        animation.cancel();
      } else {
        setShown(false);
      }
    };
  }, [page, marked]);

  if (!shown || size.width <= 0 || size.height <= 0) return null;

  const viewX = ribbon.x - RIBBON_SHADOW.reach;
  const viewW = ribbon.width + RIBBON_SHADOW.reach * 2;
  const viewH = ribbon.height + RIBBON_SHADOW.below;
  const fillId = `${id}-fill`;
  const sheenId = `${id}-sheen`;
  const shadowId = `${id}-shadow`;

  return (
    <div className="asi-bookmark-ribbon" data-side={corner} aria-hidden="true">
      <svg
        ref={markRef}
        className="asi-bookmark-ribbon__mark"
        style={{
          left: `${(viewX / size.width) * 100}%`,
          width: `${(viewW / size.width) * 100}%`,
          height: `${(viewH / size.height) * 100}%`,
        }}
        viewBox={`${viewX} 0 ${viewW} ${viewH}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={fillId} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={0} y2={ribbon.height}>
            {RIBBON_STOPS.map((stop) => (
              <stop key={stop.offset} offset={`${stop.offset * 100}%`} stopColor={stop.color} />
            ))}
          </linearGradient>
          <linearGradient id={sheenId} gradientUnits="userSpaceOnUse" x1={ribbon.x} y1={0} x2={ribbon.x + ribbon.width} y2={0}>
            {RIBBON_SHEEN.map((stop) => (
              <stop key={stop.offset} offset={`${stop.offset * 100}%`} stopColor={stop.color} stopOpacity={stop.opacity} />
            ))}
          </linearGradient>
          <filter id={shadowId} filterUnits="userSpaceOnUse" x={viewX} y={0} width={viewW} height={viewH} colorInterpolationFilters="sRGB">
            <feDropShadow
              dx={0}
              dy={RIBBON_SHADOW.offsetY}
              stdDeviation={RIBBON_SHADOW.stdDeviation}
              floodColor={RIBBON_SHADOW.rgb}
              floodOpacity={RIBBON_SHADOW.opacity}
            />
          </filter>
        </defs>
        <path d={ribbon.path} fill={`url(#${fillId})`} filter={`url(#${shadowId})`} />
        <path d={ribbon.path} fill={`url(#${sheenId})`} />
      </svg>
    </div>
  );
}
