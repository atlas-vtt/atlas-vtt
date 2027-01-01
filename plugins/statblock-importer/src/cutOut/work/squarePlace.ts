import type { Rect } from '../../geometry/rect';
import { placeKey, type CutPlace } from '../cutChoice';

/** Which part of its page a square's figure is looked for in, how large it is drawn for that, and what names the square. */

/**
 * How far beyond the square a figure is followed, by the square's side: a square is drawn around a head or a bust, and the
 * body goes on below it. All of it is less than the three token diameters a token's whole art may be long.
 */
const BESIDE = 0.6;
const BELOW = 1.4;
/** The square's side in the pixels of the art a figure is looked for in, and the most its area may be long. */
const SQUARE = 512;
const LONGEST = 1536;
/** The longer side in pixels of a token's whole art as Atlas keeps it, and of a picture the network looks at. */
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
  const side = rect[2] - rect[0];
  const beside = side * BESIDE;
  return [Math.max(0, rect[0] - beside), Math.max(0, rect[1] - beside), Math.min(page.width, rect[2] + beside), Math.min(page.height, rect[3] + side * BELOW)];
}

export function placeOf(rect: Rect, page: PageSize): PagePlace {
  const area = figureArea(rect, page);
  return { area, scale: Math.min(SQUARE / Math.max(1, rect[2] - rect[0]), LONGEST / Math.max(1, area[2] - area[0], area[3] - area[1])) };
}

/** A box of the page in the pixels of `place`. */
export const within = ([x0, y0, x1, y1]: Rect, { area, scale }: PagePlace): Rect => [(x0 - area[0]) * scale, (y0 - area[1]) * scale, (x1 - area[0]) * scale, (y1 - area[1]) * scale];

/** A box in the pixels of `place` on the page. */
export const onPage = ([x0, y0, x1, y1]: Rect, { area, scale }: PagePlace): Rect => [x0 / scale + area[0], y0 / scale + area[1], x1 / scale + area[0], y1 / scale + area[1]];

/** What names the figure found at a place pointed at; `page` names the page as it is shown now. */
export const pointKey = (page: string, at: CutPlace): string => `${page}|${placeKey(at)}`;

/** What names a square's art and the figure meant on it in the worker: all that decides it but the user's strokes. */
export const squareKey = (page: string, rect: Rect, at?: CutPlace): string => `${page}|${rect.join(',')}${at ? `|${placeKey(at)}` : ''}`;
