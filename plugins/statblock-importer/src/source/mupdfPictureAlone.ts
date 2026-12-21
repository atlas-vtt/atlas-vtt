import type { Color, Device, PDFPage, Page } from 'mupdf';
import type { Rect } from '../geometry/rect';
import { borrowedShade } from './mupdfBorrowed';
import type { Mupdf } from './mupdfLoader';
import { regionPixmapSize, toRgba } from './mupdfRender';
import type { RenderedImage } from './pdfTypes';

/**
 * A picture of a page drawn alone, for the players: the page runs through a device that hands the draw device only the
 * picture's own images, by their place in the page's drawing order as `pageImageDraws` counts it, with the clips,
 * masks and groups they are drawn under. Text, shapes and other images laid over or under the picture stay out, and
 * where the picture is not, the render is transparent. A mask is drawn whole, since what it holds shapes the picture.
 * A pattern's tile is left out whole: no picture is one (`pagePictures`). Null where nothing of the picture is drawn.
 */
/** A colour as a device callback hands it, as many components as its colour space has: a `Color`. */
const asColor = (components: number[]): Color => components as Color;

export function renderPictureAlone(mupdf: Mupdf, page: Page | PDFPage, rect: Rect, scale: number, draws: readonly number[]): RenderedImage | null {
  const [width, height] = regionPixmapSize(rect, scale);
  const matrix = mupdf.Matrix.concat(mupdf.Matrix.translate(-rect[0], -rect[1]), mupdf.Matrix.scale(scale, scale));
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], true);
  try {
    // No value: transparent. A value clears the colours to it and the alpha to opaque.
    pixmap.clear();
    const draw = new mupdf.DrawDevice(matrix, pixmap);
    const own = new Set(draws);
    let order = 0;
    let masks = 0;
    let tiles = 0;
    const shaping = (): boolean => tiles === 0;
    const marking = (): boolean => tiles === 0 && masks > 0;
    const filter: Device = new mupdf.Device({
      fillPath: (path, evenOdd, ctm, space, color, alpha) => {
        if (marking()) draw.fillPath(path, evenOdd, ctm, space, asColor(color), alpha);
        path.destroy();
      },
      strokePath: (path, stroke, ctm, space, color, alpha) => {
        if (marking()) draw.strokePath(path, stroke, ctm, space, asColor(color), alpha);
        path.destroy();
        stroke.destroy();
      },
      fillText: (text, ctm, space, color, alpha) => {
        if (marking()) draw.fillText(text, ctm, space, asColor(color), alpha);
        text.destroy();
      },
      strokeText: (text, stroke, ctm, space, color, alpha) => {
        if (marking()) draw.strokeText(text, stroke, ctm, space, asColor(color), alpha);
        text.destroy();
        stroke.destroy();
      },
      fillShade: (shade, ctm, alpha) => {
        const borrowed = borrowedShade(shade);
        if (marking()) draw.fillShade(borrowed, ctm, alpha);
      },
      fillImage: (image, ctm, alpha) => {
        if (shaping() && (masks > 0 || own.has(order))) draw.fillImage(image, ctm, alpha);
        order++;
      },
      fillImageMask: (image, ctm, space, color, alpha) => {
        if (shaping() && (masks > 0 || own.has(order))) draw.fillImageMask(image, ctm, space, asColor(color), alpha);
        order++;
      },
      clipPath: (path, evenOdd, ctm) => {
        if (shaping()) draw.clipPath(path, evenOdd, ctm);
        path.destroy();
      },
      clipStrokePath: (path, stroke, ctm) => {
        if (shaping()) draw.clipStrokePath(path, stroke, ctm);
        path.destroy();
        stroke.destroy();
      },
      clipText: (text, ctm) => {
        if (shaping()) draw.clipText(text, ctm);
        text.destroy();
      },
      clipStrokeText: (text, stroke, ctm) => {
        if (shaping()) draw.clipStrokeText(text, stroke, ctm);
        text.destroy();
        stroke.destroy();
      },
      clipImageMask: (image, ctm) => {
        if (shaping()) draw.clipImageMask(image, ctm);
      },
      popClip: () => {
        if (shaping()) draw.popClip();
      },
      beginMask: (area, luminosity, space, color) => {
        if (!shaping()) return;
        masks++;
        draw.beginMask(area, luminosity, space, asColor(color));
      },
      endMask: () => {
        if (!shaping()) return;
        masks--;
        draw.endMask();
      },
      beginGroup: (area, space, isolated, knockout, blend, alpha) => {
        if (shaping()) draw.beginGroup(area, space, isolated, knockout, blend, alpha);
      },
      endGroup: () => {
        if (shaping()) draw.endGroup();
      },
      // Its content runs, so the images in it are counted as `pageImageDraws` counts them.
      beginTile: () => {
        tiles++;
        return 0;
      },
      endTile: () => void tiles--,
    });
    try {
      page.run(filter, mupdf.Matrix.identity);
      filter.close();
      draw.close();
    } finally {
      filter.destroy();
      draw.destroy();
    }
    const image = toRgba(pixmap);
    for (let at = 3; at < image.rgba.length; at += 4) if (image.rgba[at]! > 0) return image;
    return null;
  } finally {
    pixmap.destroy();
  }
}
