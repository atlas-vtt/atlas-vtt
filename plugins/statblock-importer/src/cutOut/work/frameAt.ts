import type { PdfDocument } from '../../book/pdfDocument';
import { containsPoint, intersection, rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import { pagePictures, type PagePicture } from '../../read/pagePictures';
import type { Place } from '../figure/pointedFigure';
import type { PointAnswer, PointRequest } from './pointProtocol';
import { SIDE } from './squarePlace';

/**
 * The square for the token of the creature a GM points at. Where the page draws a picture under the point, the picture is
 * asked first, drawn small: one with transparency, or placed on paper, tells at once. Else the creature is looked for, in
 * the painting or in as much of the page around the point as a figure of books fills.
 */

type Pages = Pick<PdfDocument, 'pageSize' | 'pageArt' | 'imageDraws'>;

/** The longer side in pixels of art that is only asked what a picture's transparency says. */
const SMALL = 512;
/** Room around a picture, by its longer side: a figure on paper is told by the paper around it. */
const ROOM = 0.06;
/** A click may miss a picture by this many points and still mean the thin limb at its edge. */
const SLACK_PT = 4;

export interface FrameOptions {
  /** How often the same place was asked before in a row, for the next of what may be meant: the whole creature, another reading of it, one of a group. */
  readonly turn?: number;
  /** Only what the page itself tells at once, of the figure nearest to the place: nothing is looked for. */
  readonly told?: boolean;
}

/** Finds the square a click on a page stands for. */
export interface FrameFinder {
  /** The square for the token of the creature at `at`, in page points; `null` where there is none (print, empty paper). */
  readonly frameAt: (page: number, at: Place, signal?: AbortSignal, options?: FrameOptions) => Promise<Rect | null>;
}

export interface Pointed extends Required<FrameOptions> {
  /** What names the page as it is shown now. */
  readonly key: string;
  readonly page: number;
  /** In page points. */
  readonly at: Place;
}

/** In page points; `null` where there is no creature. */
export async function frameAt(document: Pages, { key, page, at, turn, told }: Pointed, ask: (request: PointRequest) => Promise<PointAnswer>, signal?: AbortSignal): Promise<Rect | null> {
  const size = document.pageSize(page);
  const { pageArt } = document;
  if (!pageArt) throw new Error('This book cuts nothing out.');
  const asked = async (area: Rect, framed: Rect, side: number, look: boolean): Promise<PointAnswer> => {
    const place = { area, scale: side / Math.max(rectWidth(area), rectHeight(area)) };
    const art = await pageArt.call(document, page, area, framed, place.scale);
    signal?.throwIfAborted();
    const answer = await ask({ page: key, size, art, place, at, turn, look, nearest: told });
    signal?.throwIfAborted();
    return answer;
  };

  const whole: Rect = [0, 0, size.width, size.height];
  const under = await picturesAt(document, page, at, size);
  signal?.throwIfAborted();
  for (const { rect } of under) {
    const answer = await asked(roomAround(rect, whole), rect, SMALL, false);
    if (answer.kind === 'square') return answer.square;
  }
  if (told) return null;
  const near = around(at, whole);
  const painting = under[0]?.rect;
  // A painting smaller than what would be looked at is all there is to see; the page around it only makes it smaller.
  const alone = painting && rectWidth(painting) <= rectWidth(near) && rectHeight(painting) <= rectHeight(near);
  const area = alone ? painting : near;
  const quarter = Math.min(rectWidth(area), rectHeight(area)) / 4;
  const answer = await asked(area, alone ? area : [at.x - quarter, at.y - quarter, at.x + quarter, at.y + quarter], SIDE, true);
  return answer.kind === 'square' ? answer.square : null;
}

/** The pictures drawn under a place, the one on top first. */
async function picturesAt(document: Pages, page: number, { x, y }: Place, size: { readonly width: number; readonly height: number }): Promise<PagePicture[]> {
  const draws = await document.imageDraws?.(page).catch(() => []) ?? [];
  return pagePictures(draws, size).pictures.filter(({ rect }) => containsPoint(rect, x, y, SLACK_PT)).sort((a, b) => b.order - a.order);
}

function roomAround(rect: Rect, page: Rect): Rect {
  const room = Math.max(rectWidth(rect), rectHeight(rect)) * ROOM;
  return intersection([rect[0] - room, rect[1] - room, rect[2] + room, rect[3] + room], page) ?? rect;
}

/** A square as wide as the page's shorter side, with the place in its middle as far as the page allows. */
function around({ x, y }: Place, page: Rect): Rect {
  const side = Math.min(page[2], page[3]);
  const [left, top] = [Math.max(0, Math.min(page[2] - side, x - side / 2)), Math.max(0, Math.min(page[3] - side, y - side / 2))];
  return [left, top, left + side, top + side];
}
