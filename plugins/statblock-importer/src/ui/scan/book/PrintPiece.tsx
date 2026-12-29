import React from 'react';
import type { Rect } from '../../../geometry/rect';
import { rectHeight, rectWidth, sameRect } from '../../../geometry/rect';
import { BitmapCanvas } from '../../common/BitmapCanvas';
import { renderScale, useScanRender } from '../../read/useScanRender';

/** A piece of a page as it is printed, `width` CSS pixels wide and sharp on this screen; `mark`: the part of it that is meant, lit where it is not the whole. */
export function PrintPiece({ page, rect, mark = rect, width, label }: { page: number; rect: Rect; mark?: Rect; width: number; label?: string }): React.JSX.Element {
  const bitmap = useScanRender(page, rect, renderScale(width, rectWidth(rect), activeWindow.devicePixelRatio || 1));
  const across = (points: number): string => `${(100 * points) / Math.max(1, rectWidth(rect))}%`;
  return (
    <span className="asi-print-piece" style={{ width, height: (width * rectHeight(rect)) / Math.max(1, rectWidth(rect)) }}>
      <BitmapCanvas bitmap={bitmap} className="asi-print-piece__canvas" {...(label === undefined ? {} : { label })} />
      {!sameRect(mark, rect) && <span className="asi-print-piece__mark" style={{ left: across(mark[0] - rect[0]), width: across(rectWidth(mark)) }} aria-hidden="true" />}
    </span>
  );
}
