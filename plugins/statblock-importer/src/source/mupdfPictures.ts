import { maskOfImage } from './mupdfBorrowed';
import type { Device, DisplayList, Image, Matrix, Page, Path, PDFPage, Rect as MupdfRect } from 'mupdf';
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

export function rectangularPath(path: Path): boolean {
  let moves = 0;
  let lines = 0;
  let straight = true;
  let px = 0;
  let py = 0;
  path.walk({
    moveTo(x, y) { moves++; px = x; py = y; },
    lineTo(x, y) {
      lines++;
      if (x !== px && y !== py) straight = false;
      px = x;
      py = y;
    },
    curveTo() { straight = false; },
  });
  return straight && moves === 1 && (lines === 3 || lines === 4);
}

export interface DrawDetails {
  readonly masked: boolean;
  readonly binaryMask: boolean;
  readonly pixels: number;
  readonly multiply: boolean;
  readonly opacity: number;
}

export function pageImageDraws(mupdf: Mupdf, page: Page | PDFPage | DisplayList, details?: DrawDetails[]): ImageDraw[] {
  const bounds = toRect(page.getBounds());
  const draws: ImageDraw[] = [];
  // The visible area each clip leaves, innermost last; `null` where a clip leaves nothing.
  const clips: (Rect | null)[] = [];
  const groups: { multiply: boolean; opacity: number }[] = [];
  const maskClips = new Set<number>();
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
  const drawn = (image: Image, ctm: Matrix, kind: ImageDraw['kind'], alpha: number): void => {
    try {
      if (details) {
        const mask = maskOfImage(image);
        let binaryMask = false;
        try {
          binaryMask = mask?.getBitsPerComponent() === 1;
        } finally {
          mask?.destroy();
        }
        details.push({
          binaryMask,
          pixels: image.getWidth() * image.getHeight(),
          masked: mask !== null || maskClips.size > 0 || kind === 'stencil',
          multiply: groups.some((group) => group.multiply),
          opacity: groups.reduce((opacity, group) => opacity * group.opacity, alpha),
        });
      }
    } finally {
      image.destroy();
    }
    const bbox = toRect(mupdf.Rect.transform(UNIT, ctm));
    const area = visibleNow();
    draws.push({ bbox, visible: area ? intersect(bbox, area) : null, kind: masks > 0 ? 'mask' : tiles > 0 ? 'pattern' : kind });
  };
  const device: Device = new mupdf.Device({
    clipPath: (path, _evenOdd, ctm) => {
      try {
        if (details && !rectangularPath(path)) maskClips.add(clips.length + 1);
      } finally {
        clipBy(path as unknown as Bounded, ctm);
      }
    },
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
      maskClips.add(clips.length);
    },
    popClip: () => {
      maskClips.delete(clips.length);
      clips.pop();
    },
    beginGroup: (_area, space, _isolated, _knockout, blend, opacity) => {
      space.destroy();
      groups.push({ multiply: blend === 'Multiply', opacity });
    },
    endGroup: () => void groups.pop(),
    // What is drawn between these makes a mask: none of it is seen as itself.
    beginMask: (_area, _luminosity, space) => {
      space.destroy();
      masks++;
    },
    endMask: () => {
      masks--;
      // The mask then clips what follows until its `popClip`.
      clips.push(bounds);
      maskClips.add(clips.length);
    },
    beginTile: () => {
      tiles++;
      return 0;
    },
    endTile: () => void tiles--,
    fillImage: (image, ctm, alpha) => drawn(image, ctm, 'image', alpha),
    fillImageMask: (image, ctm, colorspace, _color, alpha) => {
      try {
        drawn(image, ctm, 'stencil', alpha);
      } finally {
        colorspace.destroy();
      }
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
