import type { Rect } from '../../geometry/rect';

/** Which part of its page a square's figure is looked for in, how large it is drawn for that, and what names the square. */

/** How far around the square a figure is followed, by the square's side: past it a token shows nothing (`WholeArt.frame`). */
const AROUND = 0.6;
/** The longer side in pixels of the art a figure is looked for in, and of a token's whole art as Atlas keeps it. */
export const SIDE = 1024;

export interface PagePlace {
  readonly area: Rect;
  /** Pixels per page point. */
  readonly scale: number;
}

export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** The part of its page a square's figure is followed on. */
export function figureArea(rect: Rect, page: PageSize): Rect {
  const more = (rect[2] - rect[0]) * AROUND;
  return [Math.max(0, rect[0] - more), Math.max(0, rect[1] - more), Math.min(page.width, rect[2] + more), Math.min(page.height, rect[3] + more)];
}

export function placeOf(rect: Rect, page: PageSize): PagePlace {
  const area = figureArea(rect, page);
  return { area, scale: SIDE / Math.max(1, area[2] - area[0], area[3] - area[1]) };
}

/** A box of the page in the pixels of `place`. */
export const within = ([x0, y0, x1, y1]: Rect, { area, scale }: PagePlace): Rect => [(x0 - area[0]) * scale, (y0 - area[1]) * scale, (x1 - area[0]) * scale, (y1 - area[1]) * scale];

/** A box in the pixels of `place` on the page. */
export const onPage = ([x0, y0, x1, y1]: Rect, { area, scale }: PagePlace): Rect => [x0 / scale + area[0], y0 / scale + area[1], x1 / scale + area[0], y1 / scale + area[1]];

/** What names a square's art in the worker; `page` names the page as it is shown now. */
export const squareKey = (page: string, rect: Rect): string => `${page}|${rect.map((each) => each.toFixed(2)).join(',')}`;
