import React from 'react';
import type { PictureCircle } from '../../../atlas/tokenRing';
import { ringAroundSquare } from '../../../scanJob/book/ringCrop';
import { useAtlas } from '../../panel/PanelContext';

/** A circle as an SVG path, in a square whose side is 1. */
function circlePath({ x, y, radius }: PictureCircle): string {
  return `M ${x - radius} ${y} a ${radius} ${radius} 0 1 0 ${2 * radius} 0 a ${radius} ${radius} 0 1 0 ${-2 * radius} 0 Z`;
}

const FRAMED: PictureCircle = { x: 0.5, y: 0.5, radius: 0.5 };

/**
 * Atlas's token ring around a square's circle, where Atlas names its ring: the band covers what a token made from the
 * square hides, so the circle shows what the token will. Drawn as a vector, so it stays sharp at every zoom.
 */
export function RingPreview(): React.JSX.Element | null {
  const ring = useAtlas()?.tokens?.ring ?? null;
  if (!ring) return null;
  return (
    <svg className="asi-book-ring" viewBox="0 0 1 1" aria-hidden="true">
      <path d={`${circlePath(ringAroundSquare(ring))} ${circlePath(FRAMED)}`} fillRule="evenodd" />
    </svg>
  );
}
