import type { ColorSpace, Font, Matrix, PDFPage, Page, StrokeState, Text } from 'mupdf';
import type { Mupdf } from './mupdfLoader';

/**
 * Runs a page through a MuPDF device to see what structured text does not say: which glyphs are
 * drawn invisibly (render mode 3) and which glyph id a glyph has. Text used only as a clip is not
 * counted as invisible: books use it to show art through lettering. Only the
 * callbacks this needs are given, since MuPDF builds wrappers just for the ones present. Every
 * wrapper the device hands over is kept by MuPDF for us and destroyed here; shades are not kept,
 * so this device never asks for them.
 */

export interface DrawnGlyph {
  readonly x: number;
  readonly y: number;
  readonly font: string;
  readonly gid: number;
  readonly unicode: number;
}

export interface GlyphWalk {
  /** Origins (page space, rounded to 0.1 pt) of glyphs drawn invisibly. */
  readonly invisible: ReadonlySet<string>;
  /** Visible glyphs, when asked for. */
  readonly drawn: readonly DrawnGlyph[];
}

export function originKey(x: number, y: number): string {
  return `${Math.round(x * 10)},${Math.round(y * 10)}`;
}

export interface GlyphWalkOptions {
  /** Report every visible glyph (with its font and glyph id), not only the invisible ones. */
  readonly visible: boolean;
}

export function walkGlyphs(mupdf: Mupdf, page: Page | PDFPage, options: GlyphWalkOptions): GlyphWalk {
  const invisible = new Set<string>();
  const drawn: DrawnGlyph[] = [];

  const read = (text: Text, ctm: Matrix, hidden: boolean): void => {
    try {
      text.walk({
        showGlyph(font: Font, trm: Matrix, gid: number, unicode: number): void {
          const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4];
          const y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
          if (hidden) {
            invisible.add(originKey(x, y));
            return;
          }
          drawn.push({ x, y, font: font.getName(), gid, unicode });
        },
      });
    } finally {
      text.destroy();
    }
  };

  const visibleText = (text: Text, ctm: Matrix, colorspace: ColorSpace, stroke?: StrokeState): void => {
    colorspace.destroy();
    stroke?.destroy();
    if (options.visible) read(text, ctm, false);
    else text.destroy();
  };

  const device = new mupdf.Device({
    ignoreText: (text: Text, ctm: Matrix): void => read(text, ctm, true),
    ...(options.visible ? {
      fillText: (text: Text, ctm: Matrix, colorspace: ColorSpace): void => visibleText(text, ctm, colorspace),
      strokeText: (text: Text, stroke: StrokeState, ctm: Matrix, colorspace: ColorSpace): void => visibleText(text, ctm, colorspace, stroke),
    } : {}),
  });
  try {
    page.runPageContents(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  return { invisible, drawn };
}
