import type React from 'react';
import type { Rect } from '../../geometry/rect';

export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** A box in page points placed over the page by its share of the page, so it holds at any size and zoom. */
export function placed(rect: Rect, page: PageSize): React.CSSProperties {
  const share = (value: number, of: number): string => `${(value / Math.max(1, of)) * 100}%`;
  return { left: share(rect[0], page.width), top: share(rect[1], page.height), width: share(rect[2] - rect[0], page.width), height: share(rect[3] - rect[1], page.height) };
}
