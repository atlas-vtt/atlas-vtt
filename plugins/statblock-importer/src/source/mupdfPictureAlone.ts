import type { Color, Device, DisplayList, PDFPage, Page } from 'mupdf';
import type { Rect } from '../geometry/rect';
import { borrowedShade } from './mupdfBorrowed';
import type { Mupdf } from './mupdfLoader';
import { regionPixmapSize, toRgba } from './mupdfRender';
import type { RenderedImage } from './pdfTypes';

/** A colour as a device callback hands it, as many components as its colour space has: a `Color`. */
const asColor = (components: number[]): Color => components as Color;

/**
 * A picture of a page drawn alone, for the players: the page runs through a device that hands the draw device only the
 * picture's own images, by their place in the page's drawing order as `pageImageDraws` counts it, with the clips,
 * masks and groups they are drawn under. Text, shapes and other images laid over or under the picture stay out, and
 * where the picture is not, the render is transparent. A mask is drawn whole, since what it holds shapes the picture.
 * A pattern's tile is left out whole: no picture is one (`pagePictures`). Null where nothing of the picture is drawn.
 */
export function renderPictureAlone(mupdf: Mupdf, page: Page | PDFPage, rect: Rect, scale: number, draws: readonly number[]): RenderedImage | null {
  const own = new Set(draws);
  const image = renderFilteredPage(mupdf, page, rect, scale, { image: (order) => own.has(order) });
  for (let at = 3; at < image.rgba.length; at += 4) if (image.rgba[at]! > 0) return image;
  return null;
}

export interface PageMarks {
  readonly image: (order: number) => boolean;
  /** Filled and stroked paths outside masks and tiles, in drawing order. */
  readonly path?: (order: number) => boolean;
  readonly background?: boolean;
}

/** Replay without type. A background includes shading and patterns and starts on opaque white. */
export function renderFilteredPage(mupdf: Mupdf, page: Page | DisplayList, rect: Rect, scale: number, marks: PageMarks): RenderedImage {
  const [width, height] = regionPixmapSize(rect, scale);
  const matrix = mupdf.Matrix.concat(mupdf.Matrix.translate(-rect[0], -rect[1]), mupdf.Matrix.scale(scale, scale));
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], !marks.background);
  try {
    // No value: transparent. A value clears the colours to it and the alpha to opaque.
    if (marks.background) pixmap.clear(255);
    else pixmap.clear();
    const draw = new mupdf.DrawDevice(matrix, pixmap);
    try {
      replay(mupdf, page, draw, marks);
    } finally {
      draw.destroy();
    }
    return toRgba(pixmap);
  } finally {
    pixmap.destroy();
  }
}

function replay(mupdf: Mupdf, page: Page | DisplayList, draw: Device, marks: PageMarks): void {
  let pathOrder = 0;
  let order = 0;
  let masks = 0;
  let tiles = 0;
  const shaping = (): boolean => tiles === 0 || Boolean(marks.background);
  const marking = (): boolean => shaping() && (masks > 0 || tiles > 0);
  const keepPath = (): boolean => marking() || (tiles === 0 && Boolean(marks.path?.(pathOrder++)));
  const filter: Device = new mupdf.Device({
    fillPath: (path, evenOdd, ctm, space, color, alpha) => {
      try {
        if (keepPath()) draw.fillPath(path, evenOdd, ctm, space, asColor(color), alpha);
      } finally {
        path.destroy();
        space.destroy();
      }
    },
    strokePath: (path, stroke, ctm, space, color, alpha) => {
      try {
        if (keepPath()) draw.strokePath(path, stroke, ctm, space, asColor(color), alpha);
      } finally {
        path.destroy();
        stroke.destroy();
        space.destroy();
      }
    },
    fillText: (text, ctm, space, color, alpha) => {
      try {
        if (marking()) draw.fillText(text, ctm, space, asColor(color), alpha);
      } finally {
        text.destroy();
        space.destroy();
      }
    },
    strokeText: (text, stroke, ctm, space, color, alpha) => {
      try {
        if (marking()) draw.strokeText(text, stroke, ctm, space, asColor(color), alpha);
      } finally {
        text.destroy();
        stroke.destroy();
        space.destroy();
      }
    },
    fillShade: (shade, ctm, alpha) => {
      const borrowed = borrowedShade(shade);
      if (marking() || marks.background) draw.fillShade(borrowed, ctm, alpha);
    },
    fillImage: (image, ctm, alpha) => {
      try {
        if (marking() || (tiles === 0 && marks.image(order))) draw.fillImage(image, ctm, alpha);
        order++;
      } finally {
        image.destroy();
      }
    },
    fillImageMask: (image, ctm, space, color, alpha) => {
      try {
        if (marking() || (tiles === 0 && marks.image(order))) draw.fillImageMask(image, ctm, space, asColor(color), alpha);
        order++;
      } finally {
        image.destroy();
        space.destroy();
      }
    },
    clipPath: (path, evenOdd, ctm) => {
      try {
        if (shaping()) draw.clipPath(path, evenOdd, ctm);
      } finally {
        path.destroy();
      }
    },
    clipStrokePath: (path, stroke, ctm) => {
      try {
        if (shaping()) draw.clipStrokePath(path, stroke, ctm);
      } finally {
        path.destroy();
        stroke.destroy();
      }
    },
    clipText: (text, ctm) => {
      try {
        if (shaping()) draw.clipText(text, ctm);
      } finally {
        text.destroy();
      }
    },
    clipStrokeText: (text, stroke, ctm) => {
      try {
        if (shaping()) draw.clipStrokeText(text, stroke, ctm);
      } finally {
        text.destroy();
        stroke.destroy();
      }
    },
    clipImageMask: (image, ctm) => {
      try {
        if (shaping()) draw.clipImageMask(image, ctm);
      } finally {
        image.destroy();
      }
    },
    popClip: () => {
      if (shaping()) draw.popClip();
    },
    beginMask: (area, luminosity, space, color) => {
      try {
        if (!shaping()) return;
        masks++;
        draw.beginMask(area, luminosity, space, asColor(color));
      } finally {
        space.destroy();
      }
    },
    endMask: () => {
      if (!shaping()) return;
      masks--;
      draw.endMask();
    },
    beginGroup: (area, space, isolated, knockout, blend, alpha) => {
      try {
        if (shaping()) draw.beginGroup(area, space, isolated, knockout, blend, alpha);
      } finally {
        space.destroy();
      }
    },
    endGroup: () => {
      if (shaping()) draw.endGroup();
    },
    // Its content runs, so the images in it are counted as `pageImageDraws` counts them.
    beginTile: (area, view, xstep, ystep, ctm, _id, doc) => {
      // A cached tile would skip callbacks and change every following image index.
      if (marks.background) draw.beginTile(area, view, xstep, ystep, ctm, 0, doc);
      tiles++;
      return 0;
    },
    endTile: () => {
      tiles--;
      if (marks.background) draw.endTile();
    },
  });
  try {
    page.run(filter, mupdf.Matrix.identity);
    filter.close();
    draw.close();
  } finally {
    filter.destroy();
  }
}
