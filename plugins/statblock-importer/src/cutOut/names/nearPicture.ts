import { overlapArea, rectArea, rectCentre, rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { FigurePage } from './figurePrint';
import type { Candidate } from './printedName';

function background(page: FigurePage, rect: Rect): boolean {
  return rectArea(rect) > page.width * page.height * 0.8;
}

/** A small crop can be just one subject in a scene. Only a local caption can identify it. */
export function detailOfPicture(page: FigurePage, frame: Rect): boolean {
  return page.pictures.some((rect) => !background(page, rect) && overlapArea(frame, rect) > rectArea(frame) / 2);
}

export function pictureOf(page: FigurePage, frame: Rect): Rect | null {
  let picture: Rect | null = null;
  let best = 0.2;
  for (const rect of page.pictures) {
    if (background(page, rect)) continue;
    const overlap = overlapArea(frame, rect);
    const score = overlap / (rectArea(rect) + rectArea(frame) - overlap);
    if (score > best) {
      picture = rect;
      best = score;
    }
  }
  return picture;
}

/** Distance to the nearest edge, with the centre breaking ties between labels inside the art. */
export function distance(rect: Rect, art: Rect): number {
  const [x, y] = rectCentre(rect);
  const [cx, cy] = rectCentre(art);
  const dx = Math.max(art[0] - rect[2], rect[0] - art[2], 0);
  const dy = Math.max(art[1] - rect[3], rect[1] - art[3], 0);
  return Math.hypot(dx, dy) + Math.hypot(cx - x, cy - y) * 0.25;
}

export function closest(list: readonly Candidate[], art: Rect, margin: number): Candidate | null {
  const ordered = list.map((line) => ({ line, gap: distance(line.rect, art) })).sort((a, b) => a.gap - b.gap);
  const first = ordered[0];
  const next = ordered.find(({ line }) => line.key !== first?.line.key);
  return first && (!next || next.gap - first.gap > margin) ? first.line : null;
}

function sameColumn(line: Candidate, art: Rect): boolean {
  const x = rectCentre(line.rect)[0];
  return x >= art[0] && x <= art[2];
}

/** Repeated entry headings generally belong to the art in their own column. Across columns, compare the rows. */
export function entry(list: readonly Candidate[], art: Rect, page: FigurePage, frame: Rect): string | null {
  const mid = rectCentre(art)[1];
  const beside = list.filter((line) => line.rect[1] >= art[1] - page.height * 0.1 && line.rect[1] <= mid);
  const aligned = list.filter((line) => sameColumn(line, art));
  const above = aligned.filter((line) => line.rect[1] < mid);
  const below = aligned.filter((line) => line.rect[1] >= mid && line.rect[1] < art[3] + page.height * 0.06);
  const across = beside.filter((line) => !sameColumn(line, art));
  // A pair of headings level across the gutter usually starts the next row of entries.
  const follows = below.some((line) => !list.some((peer) => !sameColumn(peer, art) && Math.abs(peer.rect[1] - line.rect[1]) < line.size));
  if (follows && (above.length || across.length)) return null;
  const options = follows ? below : [above, beside, aligned].find((group) => group.length) ?? list;
  if (rectWidth(art) > page.width * 0.8 && new Set(options.map((line) => line.key)).size > 1) return null;
  const pick = closest(options, art, page.height * 0.04);
  // An illustration can contain several subjects. A heading far above the framed one may describe the whole scene.
  if (!pick || frame[1] - pick.rect[3] > rectHeight(frame) || distance(pick.rect, art) > page.height * 0.46) return null;
  // Two columns starting at the same height have separate reading order.
  if (sameColumn(pick, art) && list.every((peer) => peer === pick || !sameColumn(peer, art) && Math.abs(peer.rect[1] - pick.rect[1]) < pick.size)) return pick.name;
  return closest(list, art, page.height * 0.04)?.key === pick.key ? pick.name : null;
}
