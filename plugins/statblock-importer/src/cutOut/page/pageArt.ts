import type { DisplayList, Page } from 'mupdf';
import { intersection, rectArea, rectHeight, rectWidth, type Rect } from '../../geometry/rect';
import type { Mupdf } from '../../source/mupdfLoader';
import { renderFilteredPage } from '../../source/mupdfPictureAlone';
import { pageImageDraws, type DrawDetails } from '../../source/mupdfPictures';
import { MAX_RENDER_SIDE, renderRegion } from '../../source/mupdfRender';
import type { RenderedImage } from '../../source/pdfTypes';
import type { PageArt } from '../cutOut';
import { framedImages } from './framedImages';
import { ground } from './ground';
import type { PageDrawing } from './pageDrawing';
import { pagePaths } from './pagePaths';
import { paperDifference } from './paperDifference';
import { printedLines } from './printedLines';
import { softLayer } from './softLayer';
import { storedArt } from './storedArt';

function pixels(rect: Rect, area: Rect, scale: number, image: RenderedImage): Rect {
  const box = intersection(rect, area);
  if (!box) return [0, 0, 0, 0];
  return [
    Math.floor((box[0] - area[0]) * scale), Math.floor((box[1] - area[1]) * scale),
    Math.min(image.width, Math.ceil((box[2] - area[0]) * scale)), Math.min(image.height, Math.ceil((box[3] - area[1]) * scale)),
  ];
}

function extract(mupdf: Mupdf, list: DisplayList, bounds: Rect, area: Rect, framed: Rect, scale: number, onlyArt: boolean): PageDrawing {
  const details: DrawDetails[] = [];
  const images = pageImageDraws(mupdf, list, details);
  const selected = framedImages(images, details, bounds, framed);
  if (selected.effects.length) {
    const previewScale = Math.min(scale, 80 / Math.max(rectWidth(area), rectHeight(area)));
    const figure = renderFilteredPage(mupdf, list, area, previewScale, { image: (i) => selected.draws.has(i) });
    for (const index of selected.effects) {
      const layer = renderFilteredPage(mupdf, list, area, previewScale, { image: (i) => i === index });
      if (softLayer(layer, figure)) selected.draws.add(index);
    }
  }
  const paths = pagePaths(mupdf, list, area, framed, selected.rect);
  let bareRendered: RenderedImage | null = null;
  const getBare = (): RenderedImage => (bareRendered ??= renderFilteredPage(mupdf, list, area, scale, {
    background: true,
    image: (i) => !selected.print.has(i),
    path: (i) => !paths.omit.has(i),
  }));
  if (selected.masked || selected.multiply || paths.vectors.size) {
    const alone = renderFilteredPage(mupdf, list, area, scale, {
      image: (i) => selected.draws.has(i),
      path: (i) => paths.vectors.has(i),
    });
    const box = pixels(selected.rect ?? bounds, area, scale, alone);
    const exact = storedArt(alone, getBare, box, onlyArt);
    if (exact) return exact;
    // White in a Multiply image leaves the actual (possibly textured) paper unchanged.
    if (selected.multiply) return ground(getBare(), alone, box, true);
  }
  const bare = getBare();
  const box = pixels(selected.rect ?? bounds, area, scale, bare);
  const result = ground(bare, bare, box, selected.rect !== null);
  if (!selected.masked && selected.underlay && result.source === 'painted') {
    const paper = renderFilteredPage(mupdf, list, area, scale, {
      background: true,
      image: (i) => !selected.draws.has(i) && !selected.print.has(i),
      path: (i) => !paths.omit.has(i),
    });
    return paperDifference(result, paper, box);
  }
  return result;
}

/** Page coordinates follow the displayed crop and rotation. Parse the active layers only once.
 * `onlyArt`: skips rendering `bare` and `printedLines` for colour stored art (used by fine-cut import). */
export function pageArt(mupdf: Mupdf, page: Page, area: Rect, framed: Rect, scale: number, onlyArt = false): PageArt {
  if (!Number.isFinite(rectArea(area)) || !rectArea(area) || !(scale > 0)) throw new RangeError('Invalid page region');
  // Several buffers live together in the worker. Scale down the whole region instead of truncating a side.
  const fit = Math.min(scale, MAX_RENDER_SIDE / Math.max(rectWidth(area), rectHeight(area)), Math.sqrt(12_000_000 / rectArea(area)));
  const list = page.toDisplayList(false);
  try {
    try {
      const drawing = extract(mupdf, list, page.getBounds(), area, framed, fit, onlyArt);
      const print = onlyArt && drawing.source === 'stored' ? [] : printedLines(list, area, fit);
      return { ...drawing, print };
    } catch {
      // A native render can still handle content the JS device cannot replay (e.g. spot colour spaces).
      const bare = renderRegion(mupdf, page, area, fit);
      return { source: 'painted', bare, art: null, known: { width: bare.width, height: bare.height, data: new Uint8Array(bare.width * bare.height).fill(128) }, print: printedLines(list, area, fit) };
    }
  } finally {
    list.destroy();
  }
}
