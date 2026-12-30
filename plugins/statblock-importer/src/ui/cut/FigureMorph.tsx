import React, { useLayoutEffect, useRef } from 'react';
import type { Rect } from '../../geometry/rect';
import { reducedMotionIn } from '../common/usePrefersReducedMotion';
import type { PageSize } from '../read/placed';
import { ownerName, type FigureMorphing } from './cutStage';
import { SETTLE_FRAMES, SETTLE_MS } from './liftFrames';
import { useBookView } from '../scan/book/BookContext';
import { useExtractionState } from '../scan/useExtraction';
import { useCutStage } from './useCut';

/** How long the outline is on its way, and how long it is seen there. */
const MORPH_MS = 340;
const STAYS_MS = 260;
const GOES_MS = 200;

/** Quick at first and slow to its end. */
const eased = (share: number): number => 1 - (1 - share) ** 3;

/** `from` as `to` moved and scaled, about its upper left corner. */
function asBefore(from: Rect, to: Rect, pixels: number): string {
  return `translate(${(from[0] - to[0]) * pixels}px, ${(from[1] - to[1]) * pixels}px) scale(${(from[2] - from[0]) / (to[2] - to[0])})`;
}

interface MorphingProps {
  readonly morph: FigureMorphing;
  readonly page: PageSize;
  /** It goes now, and then it is gone. */
  readonly onThere: () => void;
  readonly onDone: () => void;
}

function Morphing({ morph: { id, way, from, to }, page, onThere, onDone }: MorphingProps): React.JSX.Element {
  const root = useRef<SVGSVGElement>(null);
  const told = useRef({ onThere, onDone });
  told.current = { onThere, onDone };
  useLayoutEffect(() => {
    const element = root.current;
    const win = element?.ownerDocument.defaultView;
    if (!element || !win) return undefined;
    const lines = [...element.querySelectorAll('path')];
    const draw = (share: number): void => {
      const line = way.at(share);
      for (const each of lines) each.setAttribute('d', line);
    };
    const still = reducedMotionIn(element);
    draw(still ? 1 : 0);
    const playing: Animation[] = [];
    if (!still) {
      const name = CSS.escape(ownerName({ kind: 'token', id }));
      const square = element.parentElement?.querySelector(`[data-square-of="${name}"]`);
      const pixels = element.getBoundingClientRect().width / page.width;
      if (square) playing.push(square.animate([{ transformOrigin: '0 0', transform: asBefore(from, to, pixels) }, { transformOrigin: '0 0', transform: 'none' }], { duration: MORPH_MS, easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' }));
      const ring = element.closest('.asi-scan')?.querySelector(`[data-token="${CSS.escape(id)}"] .asi-book-token-art`);
      if (ring) playing.push(ring.animate(SETTLE_FRAMES, { duration: SETTLE_MS, delay: MORPH_MS / 2 }));
    }
    const stays = element.animate(null, { duration: (still ? 0 : MORPH_MS) + STAYS_MS });
    stays.onfinish = () => {
      told.current.onThere();
      const going = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GOES_MS, fill: 'forwards' });
      going.onfinish = () => told.current.onDone();
      playing.push(going);
    };
    playing.push(stays);
    let [frame, began] = [0, -1];
    const step = (now: number): void => {
      if (began < 0) began = now;
      const share = Math.min(1, (now - began) / MORPH_MS);
      draw(eased(share));
      if (share < 1) frame = win.requestAnimationFrame(step);
    };
    if (!still) frame = win.requestAnimationFrame(step);
    return () => {
      win.cancelAnimationFrame(frame);
      for (const each of playing) each.cancel();
    };
  }, [id, way, from, to, page.width]);
  return (
    <svg ref={root} className="asi-cut-standing asi-cut-morph" viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="asi-cut-standing__glow" />
      <path className="asi-cut-line asi-cut-line--shade" />
      <path className="asi-cut-standing__figure" />
    </svg>
  );
}

/** A token's outline on its way from what was taken first to the next reading of its place, its square going along. */
export function FigureMorph({ page, size }: { readonly page: number; readonly size: PageSize }): React.JSX.Element | null {
  const { stage } = useBookView();
  const morph = useCutStage((state) => (state.morph?.page === page ? state.morph : null));
  // Undone, moved or removed meanwhile, it goes nowhere any more.
  const goes = useExtractionState(({ draft }) => morph !== null && draft?.tokens.find(({ id }) => id === morph.id)?.crop.rect === morph.to);
  if (!morph || !goes) return null;
  const change = (next: typeof morph | null): void => stage.setState((state) => (state.morph?.way === morph.way ? { morph: next } : state));
  return <Morphing morph={morph} page={size} onThere={() => change({ ...morph, there: true })} onDone={() => change(null)} />;
}
