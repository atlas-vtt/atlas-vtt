import { rectArea, type Rect } from '../geometry/rect';
import type { ImageDraw } from '../source/pdfTypes';
import type { PagePoint } from './spreads';

/**
 * The pictures of a page a GM may show the players with one press, from the images the page draws (`ImageDraw`), by
 * rules read off real books. Pure.
 */

/**
 * A picture of the page: what of it shows, where it lies in the page's drawing order (higher is on top), and its own
 * images by their places in that order, to draw it alone (`renderPictureAlone`).
 */
export interface PagePicture {
  readonly rect: Rect;
  readonly order: number;
  readonly draws: readonly number[];
}

/** What became of a page's images, for the rules' report. */
export interface PictureCount {
  readonly pictures: number;
  /** Images drawn into one picture with another (strips, tiles), counted once each beyond the first. */
  readonly joined: number;
  readonly background: number;
  readonly small: number;
  /** Stencils, masks, patterns' tiles and images of which nothing shows. */
  readonly unseen: number;
}

/** A picture showing over this share of the page is its paper or background, or the whole page of a scan. */
export const BACKGROUND_SHARE = 0.85;
/** Below this share of the page a picture is an ornament, an icon or a rule. */
export const LEAST_SHARE = 0.012;
/** A picture narrower or lower than this many points is a rule, a band or a logo, however long. */
export const LEAST_SIDE_PT = 60;
/** A picture over this many times as long as it is wide is a band or a border along the page. */
export const BAND_RATIO = 5;
/** Images whose edges lie within this many points, side by side over a shared stretch, are strips or tiles of one picture. */
export const JOIN_PT = 2;

/** Whether two boxes meet edge to edge (within `JOIN_PT`, a hair apart or a hair over) along a stretch they share. */
function meet(a: Rect, b: Rect): boolean {
  const gapX = Math.max(a[0], b[0]) - Math.min(a[2], b[2]);
  const gapY = Math.max(a[1], b[1]) - Math.min(a[3], b[3]);
  const edge = (gap: number): boolean => gap >= -JOIN_PT && gap <= JOIN_PT;
  return (edge(gapX) && gapY < -JOIN_PT) || (edge(gapY) && gapX < -JOIN_PT);
}

function union(a: Rect, b: Rect): Rect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

interface Group {
  rect: Rect;
  order: number;
  draws: number[];
}

/** Joins the boxes that meet into groups, until no two groups meet. */
function joined(boxes: readonly { readonly rect: Rect; readonly order: number }[]): Group[] {
  let groups: Group[] = boxes.map((box) => ({ rect: box.rect, order: box.order, draws: [box.order] }));
  for (let changed = true; changed;) {
    changed = false;
    const next: Group[] = [];
    for (const group of groups) {
      const into = next.find((other) => meet(other.rect, group.rect));
      if (!into) {
        next.push({ ...group, draws: [...group.draws] });
        continue;
      }
      into.rect = union(into.rect, group.rect);
      into.order = Math.max(into.order, group.order);
      into.draws.push(...group.draws);
      changed = true;
    }
    groups = next;
  }
  return groups;
}

/** The pictures of a page `width` by `height` points, and what became of its images. */
export function pagePictures(draws: readonly ImageDraw[], size: { readonly width: number; readonly height: number }): { readonly pictures: PagePicture[]; readonly count: PictureCount } {
  const page = Math.max(1, size.width * size.height);
  const background = (rect: Rect): boolean => rectArea(rect) / page > BACKGROUND_SHARE;
  const small = (rect: Rect): boolean => {
    const short = Math.min(rect[2] - rect[0], rect[3] - rect[1]);
    const long = Math.max(rect[2] - rect[0], rect[3] - rect[1]);
    return rectArea(rect) / page < LEAST_SHARE || short < LEAST_SIDE_PT || long > short * BAND_RATIO;
  };
  let unseen = 0;
  let backgrounds = 0;
  const seen: { rect: Rect; order: number }[] = [];
  draws.forEach((draw, order) => {
    if (draw.kind !== 'image' || !draw.visible) unseen++;
    else if (background(draw.visible)) backgrounds++;
    else seen.push({ rect: draw.visible, order });
  });
  const pictures: PagePicture[] = [];
  let joinedCount = 0;
  let smallCount = 0;
  for (const group of joined(seen)) {
    if (background(group.rect)) backgrounds += group.draws.length;
    else if (small(group.rect)) smallCount += group.draws.length;
    else {
      pictures.push({ rect: group.rect, order: group.order, draws: [...group.draws].sort((a, b) => a - b) });
      joinedCount += group.draws.length - 1;
    }
  }
  return { pictures, count: { pictures: pictures.length, joined: joinedCount, background: backgrounds, small: smallCount, unseen } };
}

/** The picture under `point`, the one on top where two overlap; `null` for none. */
export function pictureAt(pictures: readonly PagePicture[], point: PagePoint): PagePicture | null {
  let found: PagePicture | null = null;
  for (const picture of pictures) {
    const [x0, y0, x1, y1] = picture.rect;
    if (point.x >= x0 && point.x <= x1 && point.y >= y0 && point.y <= y1 && (!found || picture.order > found.order)) found = picture;
  }
  return found;
}
