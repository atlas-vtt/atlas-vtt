import type React from 'react';
import type { Rect } from '../../../geometry/rect';
import type { PageSize } from '../../read/placed';

/** A card's room below what it asks about: something that ends lower on its page gets it above. */
const ROOM_BELOW = 0.8;

const share = (value: number, of: number): string => `${(value / Math.max(1, of)) * 100}%`;

/**
 * Where a question's card stands by the box it asks about: below it, above where the box ends low on its page, lined
 * up with the box's side nearer the page's middle, so it stays on the page. Pure.
 */
export function cardPlace(rect: Rect, page: PageSize): { readonly style: React.CSSProperties; readonly above: boolean } {
  const above = rect[3] / Math.max(1, page.height) > ROOM_BELOW;
  const side = rect[0] > page.width / 2 ? { right: share(page.width - rect[2], page.width) } : { left: share(rect[0], page.width) };
  return { style: { ...side, top: share(above ? rect[1] : rect[3], page.height) }, above };
}
