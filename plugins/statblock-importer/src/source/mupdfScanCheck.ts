import type { ColorSpace, Image, Matrix, PDFPage, Page, StrokeState, Text } from 'mupdf';
import type { Mupdf } from './mupdfLoader';

/**
 * Tells a scanned page from a printed one: a scan is one picture over the whole page, with its
 * recognised text either drawn invisibly or drawn first and covered by the picture. A page of a
 * book made as a PDF may have a picture behind it too, but its text is drawn on top. So a page is
 * a scan when a picture covers it and next to no text is drawn visibly after that picture.
 */

/** A picture covers the page when it holds at least this share of it. */
const COVERS = 0.9;
/** Fewer glyphs than this drawn over the picture are stray marks, not the page's text. */
const FEW_GLYPHS = 40;

function glyphsOf(text: Text): number {
  let glyphs = 0;
  try {
    text.walk({
      showGlyph(): void {
        glyphs++;
      },
    });
  } finally {
    text.destroy();
  }
  return glyphs;
}

/** The share of the page (`width` by `height`, at the origin) inside the box an image is drawn into. */
function coveredShare(ctm: Matrix, width: number, height: number): number {
  const xs = [ctm[4], ctm[4] + ctm[0], ctm[4] + ctm[2], ctm[4] + ctm[0] + ctm[2]];
  const ys = [ctm[5], ctm[5] + ctm[1], ctm[5] + ctm[3], ctm[5] + ctm[1] + ctm[3]];
  const across = Math.min(width, Math.max(...xs)) - Math.max(0, Math.min(...xs));
  const down = Math.min(height, Math.max(...ys)) - Math.max(0, Math.min(...ys));
  return (Math.max(0, across) * Math.max(0, down)) / Math.max(1, width * height);
}

export function isScannedPage(mupdf: Mupdf, page: Page | PDFPage): boolean {
  const [x0, y0, x1, y1] = page.getBounds();
  let covered = false;
  let glyphsOver = 0;
  const device = new mupdf.Device({
    fillText(text: Text, _ctm: Matrix, colorspace: ColorSpace): void {
      colorspace.destroy();
      glyphsOver += glyphsOf(text);
    },
    strokeText(text: Text, stroke: StrokeState, _ctm: Matrix, colorspace: ColorSpace): void {
      colorspace.destroy();
      stroke.destroy();
      glyphsOver += glyphsOf(text);
    },
    fillImage(image: Image, ctm: Matrix, alpha: number): void {
      const mask = image.getMask();
      mask?.destroy();
      image.destroy();
      // A picture with a mask, or drawn faintly, lets what is under it show.
      if (mask || alpha < 1 || coveredShare(ctm, x1 - x0, y1 - y0) < COVERS) return;
      covered = true;
      glyphsOver = 0;
    },
  });
  try {
    // Page contents alone, in page space: annotations are no part of a scan.
    page.runPageContents(device, mupdf.Matrix.translate(-x0, -y0));
    device.close();
  } finally {
    device.destroy();
  }
  return covered && glyphsOver < FEW_GLYPHS;
}
