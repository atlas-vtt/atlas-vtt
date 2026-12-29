import React from 'react';
import type { Rect } from '../../../geometry/rect';
import { rectHeight, rectWidth } from '../../../geometry/rect';
import { BitmapCanvas } from '../../common/BitmapCanvas';
import { renderScale, useScanRender } from '../../read/useScanRender';

/** A piece of a page as it is printed, `width` CSS pixels wide and sharp on this screen. */
export function PrintPiece({ page, rect, width, label }: { page: number; rect: Rect; width: number; label?: string }): React.JSX.Element {
  const bitmap = useScanRender(page, rect, renderScale(width, rectWidth(rect), activeWindow.devicePixelRatio || 1));
  return (
    <span className="asi-print-piece" style={{ width, height: (width * rectHeight(rect)) / Math.max(1, rectWidth(rect)) }}>
      <BitmapCanvas bitmap={bitmap} className="asi-print-piece__canvas" {...(label === undefined ? {} : { label })} />
    </span>
  );
}
