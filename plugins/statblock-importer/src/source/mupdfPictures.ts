import type { Device, Matrix, Page, PDFPage, Rect as MupdfRect } from 'mupdf';
import type { Rect } from '../geometry/rect';
import type { Mupdf } from './mupdfLoader';
import type { ImageDraw } from './pdfTypes';

/**
 * The images a page draws, in the order it draws them, each where it lands and what of it shows: within the page and
 * within every clip it is drawn under (a frame, a crop), so a picture cut by either is its visible part. The page is run
 * through a device that keeps only that: no image is decoded and nothing is drawn.
 */

type Bounded = { getBounds(stroke: null, ctm: Matrix): MupdfRect; destroy(): void };

const UNIT: MupdfRect = [0, 0, 1, 1];

function intersect(a: Rect, b: Rect): Rect | null {
  const box: Rect = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return box[0] < box[2] && box[1] < box[3] ? box : null;
}

function toRect(rect: MupdfRect): Rect {
  return [rect[0], rect[1], rect[2], rect[3]];
}

export function pageImageDraws(mupdf: Mupdf, page: Page | PDFPage): ImageDraw[] {
  const bounds = toRect(page.getBounds());
  const draws: ImageDraw[] = [];
  // The visible area each clip leaves, innermost last; `null` where a clip leaves nothing.
  const clips: (Rect | null)[] = [];
  let masks = 0;
  let tiles = 0;
  const visibleNow = (): Rect | null => clips.reduce<Rect | null>((area, clip) => (area && clip ? intersect(area, clip) : null), bounds);
  const clipBy = (shape: Bounded, ctm: Matrix): void => {
    try {
      clips.push(intersect(toRect(shape.getBounds(null, ctm)), bounds) ?? null);
    } finally {
      shape.destroy();
    }
  };
  const drawn = (ctm: Matrix, kind: ImageDraw['kind']): void => {
    const bbox = toRect(mupdf.Rect.transform(UNIT, ctm));
    const area = visibleNow();
    draws.push({ bbox, visible: area ? intersect(bbox, area) : null, kind: masks > 0 ? 'mask' : tiles > 0 ? 'pattern' : kind });
  };
  const device: Device = new mupdf.Device({
    clipPath: (path, _evenOdd, ctm) => clipBy(path as unknown as Bounded, ctm),
    clipStrokePath: (path, stroke, ctm) => {
      stroke.destroy();
      clipBy(path as unknown as Bounded, ctm);
    },
    clipText: (text, ctm) => clipBy(text as unknown as Bounded, ctm),
    clipStrokeText: (text, stroke, ctm) => {
      stroke.destroy();
      clipBy(text as unknown as Bounded, ctm);
    },
    clipImageMask: (image, ctm) => {
      image.destroy();
      clips.push(intersect(toRect(mupdf.Rect.transform(UNIT, ctm)), bounds));
    },
    popClip: () => void clips.pop(),
    // What is drawn between these makes a mask: none of it is seen as itself.
    beginMask: () => void masks++,
    endMask: () => {
      masks--;
      // The mask then clips what follows until its `popClip`.
      clips.push(bounds);
    },
    beginTile: () => {
      tiles++;
      return 0;
    },
    endTile: () => void tiles--,
    fillImage: (image, ctm) => {
      image.destroy();
      drawn(ctm, 'image');
    },
    fillImageMask: (image, ctm, colorspace) => {
      image.destroy();
      colorspace.destroy();
      drawn(ctm, 'stencil');
    },
  });
  try {
    page.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  return draws;
}
