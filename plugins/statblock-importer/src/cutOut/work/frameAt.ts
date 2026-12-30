import type { PdfDocument } from '../../book/pdfDocument';
import { containsPoint, intersection, rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import { pagePictures, type PagePicture } from '../../read/pagePictures';
import type { PageArt } from '../cutOut';
import type { Place } from '../figure/pointedFigure';
import type { PointAnswer, PointRequest } from './pointProtocol';

/**
 * The square for the token of the creature a GM points at. Where the page draws a picture under the point, the picture is
 * asked first, drawn small: one with transparency, or placed on paper, tells at once. Else the creature is looked for, in
 * the painting or in as much of the page around the point as a figure of books fills.
 */

type Pages = Pick<PdfDocument, 'pageSize' | 'pageArt' | 'imageDraws'>;

export interface FoundSquare {
  /** In page points. */
  readonly square: Rect;
  /** Where the network found it: the art it looked at, for the cut to start from. */
  readonly seen: { readonly key: string; readonly area: Rect; readonly scale: number } | null;
}

/** The longer side of the art, in pixels: small to ask what a picture's transparency says, and as large as a cut's to look. */
const SMALL = 512;
const LARGE = 1024;
/** Room around a picture, by its longer side: a figure on paper is told by the paper around it. */
const ROOM = 0.06;
/** A click may miss a picture by this many points and still mean the thin limb at its edge. */
const SLACK_PT = 4;

export async function frameAt(document: Pages, page: number, at: Place, key: string, ask: (request: PointRequest) => Promise<PointAnswer>, signal?: AbortSignal): Promise<FoundSquare | null> {
  const size = document.pageSize(page);
  const { pageArt } = document;
  if (!pageArt) throw new Error('This book cuts nothing out.');
  const whole: Rect = [0, 0, size.width, size.height];
  const asked = async (area: Rect, framed: Rect, side: number, look: boolean): Promise<FoundSquare | 'nothing' | 'unsure'> => {
    const scale = side / Math.max(rectWidth(area), rectHeight(area));
    const art: PageArt = await pageArt.call(document, page, area, framed, scale);
    signal?.throwIfAborted();
    const inArt = ([x0, y0, x1, y1]: Rect): Rect => [(x0 - area[0]) * scale, (y0 - area[1]) * scale, (x1 - area[0]) * scale, (y1 - area[1]) * scale];
    const answer = await ask({ key, art, at: { x: (at.x - area[0]) * scale, y: (at.y - area[1]) * scale }, page: inArt(whole), look });
    signal?.throwIfAborted();
    if (answer.kind !== 'square') return answer.kind;
    const [x0, y0, x1, y1] = answer.square;
    return { square: [x0 / scale + area[0], y0 / scale + area[1], x1 / scale + area[0], y1 / scale + area[1]], seen: answer.seen ? { key, area, scale } : null };
  };

  const under = await picturesAt(document, page, at, size);
  signal?.throwIfAborted();
  for (const { rect } of under) {
    const found = await asked(roomAround(rect, whole), rect, SMALL, false);
    if (typeof found !== 'string') return found;
  }
  const near = around(at, whole);
  const painting = under[0]?.rect;
  // A painting smaller than what would be looked at is all there is to see; the page around it only makes it smaller.
  const area = painting && rectWidth(painting) <= rectWidth(near) && rectHeight(painting) <= rectHeight(near) ? painting : near;
  const quarter = Math.min(rectWidth(area), rectHeight(area)) / 4;
  const found = await asked(area, [at.x - quarter, at.y - quarter, at.x + quarter, at.y + quarter], LARGE, true);
  return typeof found === 'string' ? null : found;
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
