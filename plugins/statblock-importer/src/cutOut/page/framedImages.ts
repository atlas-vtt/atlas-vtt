import { intersection, overlapArea, rectArea, rectCentre, rectHeight, rectWidth, unionRect, type Rect } from '../../geometry/rect';
import { BACKGROUND_SHARE, BAND_RATIO, JOIN_PT } from '../../read/pagePictures';
import type { DrawDetails } from '../../source/mupdfPictures';
import type { ImageDraw, RenderedImage } from '../../source/pdfTypes';
import { layerOf, overWash, softLayer } from './softLayer';

interface Picture extends DrawDetails {
  readonly rect: Rect;
  readonly draws: number[];
}

export interface Selection {
  readonly draws: Set<number>;
  readonly print: Set<number>;
  readonly rect: Rect | null;
  readonly masked: boolean;
  readonly multiply: boolean;
  readonly underlay: boolean;
}

function strips(pictures: Picture[], vertical: boolean): Picture[] {
  const x = vertical ? 1 : 0;
  const y = vertical ? 0 : 1;
  const groups: Picture[] = [];
  pictures.sort((a, b) => a.rect[y] - b.rect[y] || a.rect[x] - b.rect[x]);
  for (const picture of pictures) {
    const last = groups.at(-1);
    const a = last?.rect;
    const b = picture.rect;
    // A tile shares a whole edge. A short common stretch is often the next picture in the column.
    if (last && a && last.multiply === picture.multiply && Math.abs(a[x + 2]! - b[x]) <= JOIN_PT
      && Math.abs(a[y] - b[y]) <= JOIN_PT && Math.abs(a[y + 2]! - b[y + 2]!) <= JOIN_PT) {
      for (const draw of picture.draws) last.draws.push(draw);
      groups[groups.length - 1] = { ...last, rect: unionRect(a, b), masked: last.masked || picture.masked };
    } else groups.push(picture);
  }
  return groups;
}

function middle(framed: Rect): Rect {
  const [x, y] = rectCentre(framed);
  return [(framed[0] + x) / 2, (framed[1] + y) / 2, (framed[2] + x) / 2, (framed[3] + y) / 2];
}

function strength(picture: Picture, framed: Rect, page: Rect, centre: Rect): number {
  const { rect, masked, opacity } = picture;
  const shared = overlapArea(framed, rect);
  const width = rectWidth(rect);
  const height = rectHeight(rect);
  if (!shared || Math.max(width, height) > BAND_RATIO * Math.min(width, height)) return 0;
  const full = rectArea(rect) >= BACKGROUND_SHARE * rectArea(page);
  if (full && !masked) return 0;
  const fit = (shared + 2 * overlapArea(rect, centre)) / Math.sqrt(rectArea(rect) * rectArea(framed));
  return fit * opacity * (full ? 0.45 : masked ? 1.65 : 1);
}

type Preview = (draws: readonly number[]) => RenderedImage;

function foreground(
  primary: Picture, layers: { picture: Picture; contender: boolean }[], draws: Set<number>, preview: Preview,
): Picture {
  const others = layers.map(({ picture, contender }) => ({ picture, contender, layer: layerOf(preview(picture.draws)) }));
  const first = { picture: primary, layer: layerOf(preview(primary.draws)) };
  let subject = first;
  for (const candidate of others) {
    if (candidate.contender && candidate.picture.draws[0]! > subject.picture.draws[0]!
      && overWash(candidate.layer, subject.layer)) subject = candidate;
  }
  // Judge a shadow against the final figure, even when it was drawn between the wash and the figure.
  for (const { picture, layer } of [first, ...others]) {
    if (picture === subject.picture || !softLayer(layer, subject.layer, picture.draws[0]! < subject.picture.draws[0]!)) continue;
    for (const order of picture.draws) draws.add(order);
  }
  return subject.picture;
}

export function framedImages(
  images: ImageDraw[], details: DrawDetails[], page: Rect, framed: Rect,
  preview: Preview,
): Selection {
  const centre = middle(framed);
  const central = (rect: Rect): boolean => overlapArea(rect, centre) > Math.min(rectArea(rect), rectArea(centre)) / 2;
  const print = new Set<number>();
  const entries: Picture[] = [];
  images.forEach(({ visible, kind }, order) => {
    const info = details[order]!;
    if (!visible || kind === 'pattern' || kind === 'mask' || !info.opacity || (kind === 'stencil' && info.pixels === 1)) return;
    const previous = entries.at(-1);
    // Mixed-raster scans put the sharp print over the same full-page scan through a one-bit mask.
    if (info.binaryMask && previous && !previous.masked && previous.pixels === info.pixels
      && overlapArea(previous.rect, visible) >= BACKGROUND_SHARE * rectArea(page)) {
      print.add(order);
      return;
    }
    entries.push({ ...info, rect: visible, draws: [order] });
  });
  const candidates = strips(strips(entries, false), true)
    .map((picture) => ({ picture, score: strength(picture, framed, page, centre) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.picture.draws[0]! - a.picture.draws[0]!);
  const best = candidates[0];
  const draws = new Set<number>();
  const empty = { draws, print, rect: null, masked: false, multiply: false, underlay: false };
  if (!best || best.score < 0.1) return empty;
  let primary = best.picture;
  // A cutout over a scene can win on shape, but a tab at the foot of the picture cannot.
  const above = candidates.find(({ picture, score }) => picture.masked && picture.draws[0]! > primary.draws[0]!
    && central(picture.rect) && score >= best.score / 3 && overlapArea(primary.rect, picture.rect) > rectArea(picture.rect) * 0.6);
  if (!primary.masked && above) primary = above.picture;
  // Texture and splatter plates often multiply behind a foreground with a much larger transparent canvas.
  if (primary.multiply) {
    const top = candidates.find(({ picture }) => picture.masked && !picture.multiply
      && picture.draws[0]! > primary.draws[0]! && overlapArea(picture.rect, framed) > rectArea(framed) / 2);
    if (top) primary = top.picture;
  }
  if (primary.masked) {
    const layers = candidates.filter(({ picture }) => picture !== primary && picture.masked
      && rectArea(picture.rect) < BACKGROUND_SHARE * rectArea(page)
      && overlapArea(picture.rect, primary.rect) > rectArea(picture.rect) * 0.6).slice(0, 2);
    if (layers.length) {
      primary = foreground(primary, layers.map(({ picture, score }) => ({
        picture, contender: central(picture.rect) && score >= best.score / 3,
      })), draws, preview);
    }
  }
  let rect = primary.rect;
  for (const { picture, score } of candidates) {
    const shared = intersection(picture.rect, primary.rect);
    const separate = !shared || rectArea(shared) < 0.1 * Math.min(rectArea(primary.rect), rectArea(picture.rect));
    const companion = separate && score >= best.score / 4 && picture.masked === primary.masked
      && overlapArea(framed, picture.rect) >= rectArea(picture.rect) * 0.65;
    if (picture !== primary && !companion) continue;
    rect = unionRect(rect, picture.rect);
    for (const order of picture.draws) draws.add(order);
  }
  // A Multiply illustration on the page's paper often continues behind an ornamental
  // tab or panel. Keep the actual paper underneath, leaving out the images on its margins.
  if (primary.multiply && !primary.masked) {
    images.forEach(({ visible, kind }, order) => {
      if (order > primary.draws[0]! && visible && kind === 'image' && !draws.has(order)
        && overlapArea(visible, rect) && !central(visible)) print.add(order);
    });
  }
  const underlay = entries.some((picture) => picture.draws[0]! < primary.draws[0]!
    && rectArea(picture.rect) >= BACKGROUND_SHARE * rectArea(page));
  return { draws, print, rect, masked: primary.masked, multiply: primary.multiply, underlay };
}
