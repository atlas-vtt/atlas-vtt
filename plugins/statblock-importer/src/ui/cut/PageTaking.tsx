import React, { useLayoutEffect, useRef } from 'react';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import type { PageSize } from '../read/placed';
import type { StandingFigure, Take } from './cutStage';
import { useCutStage } from './useCut';

/** What a click would take, shown while the pointer rests on it: its own outline in light, and a little light on it. */
export function StandingShown({ figure, page }: { readonly figure: StandingFigure; readonly page: PageSize }): React.JSX.Element {
  return (
    <svg className="asi-cut-standing" viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="asi-cut-standing__glow" d={figure.outline} />
      <path className="asi-cut-line asi-cut-line--shade" d={figure.outline} />
      <path className="asi-cut-standing__figure" d={figure.outline} />
    </svg>
  );
}

/** How wide the ring of a click is drawn, in CSS pixels. */
const RING = 44;
const GROWS_MS = 260;

/**
 * The ring of light a click on a page makes under the pointer: there at once, breathing while the creature is looked
 * for, then as large as the square that was found, or fading where there is nothing.
 */
function TakenRing({ take, page }: { readonly take: Take; readonly page: PageSize }): React.JSX.Element {
  const ring = useRef<HTMLSpanElement>(null);
  const { at, rect, nothing } = take;
  useLayoutEffect(() => {
    const element = ring.current;
    const width = element?.offsetParent?.clientWidth ?? 0;
    if (!element || !rect || width === 0 || reducedMotionIn(element)) return undefined;
    const scale = width / page.width;
    const [x, y] = [((rect[0] + rect[2]) / 2 - at.x) * scale, ((rect[1] + rect[3]) / 2 - at.y) * scale];
    const grown = ((rect[2] - rect[0]) * scale) / RING;
    const growing = element.animate([
      { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
      { opacity: 0.9, offset: 0.55 },
      { transform: `translate(${x}px, ${y}px) scale(${grown})`, opacity: 0 },
    ], { duration: GROWS_MS, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' });
    return () => growing.cancel();
  }, [rect, at, page.width]);
  return (
    <span className="asi-cut-taking" style={{ left: `${(at.x / page.width) * 100}%`, top: `${(at.y / page.height) * 100}%` }} data-found={rect ? '' : undefined} data-nothing={nothing || undefined} aria-hidden="true">
      <span ref={ring} className="asi-cut-taking__ring" />
      <span className="asi-cut-taking__wave" />
      <span className="asi-cut-taking__wave" />
    </span>
  );
}

/** How far from a click the page is as dark as it gets, of its width. */
const LOOKED_AT = 0.95;

/**
 * The rings of the clicks on a page. While one is looked into, the pages darken away from it: both pages of a spread as
 * one, so the place is told as this page would name it, also where it lies on the other.
 */
export function TakenRings({ page, size }: { readonly page: number; readonly size: PageSize }): React.JSX.Element {
  const takes = useCutStage((state) => state.takes);
  const looking = takes.find((take) => !take.rect && !take.nothing);
  const place = useRef<Take['at']>({ x: 0, y: 0 });
  // It stays where it was while it goes.
  if (looking) place.current = { x: looking.at.x + (looking.page - page) * size.width, y: looking.at.y };
  const { x, y } = place.current;
  const percent = (share: number): string => `${share * 100}%`;
  const looked = { '--asi-look-x': percent(x / size.width), '--asi-look-y': percent(y / size.height), '--asi-look-across': percent(LOOKED_AT), '--asi-look-down': percent((LOOKED_AT * size.width) / size.height) } as React.CSSProperties;
  return (
    <>
      <span className="asi-cut-looking" data-active={looking ? '' : undefined} style={looked} aria-hidden="true" />
      {takes.filter((take) => take.page === page).map((take) => <TakenRing key={take.key} take={take} page={size} />)}
    </>
  );
}
