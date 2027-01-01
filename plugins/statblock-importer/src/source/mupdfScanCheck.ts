import { maskOfImage } from './mupdfBorrowed';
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
const LETTER = /\p{L}/u;

export interface PageCoverageSample {
  readonly letters: number;
  /** Visible glyphs whose font says no letter for them. */
  readonly nameless: number;
  readonly scanned: boolean;
}

function isLetterCode(code: number): boolean {
  if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) return true;
  if (code < 128) return false;
  return LETTER.test(String.fromCodePoint(code));
}

/** What MuPDF gives a glyph its font says no letter for. */
const NAMELESS = 0xfffd;

/** The share of the page (`width` by `height`, at the origin) inside the box an image is drawn into. */
function coveredShare(ctm: Matrix, width: number, height: number): number {
  const x0 = ctm[4];
  const x1 = x0 + ctm[0];
  const x2 = x0 + ctm[2];
  const x3 = x1 + ctm[2];
  const y0 = ctm[5];
  const y1 = y0 + ctm[1];
  const y2 = y0 + ctm[3];
  const y3 = y1 + ctm[3];
  const across = Math.min(width, Math.max(x0, x1, x2, x3)) - Math.max(0, Math.min(x0, x1, x2, x3));
  const down = Math.min(height, Math.max(y0, y1, y2, y3)) - Math.max(0, Math.min(y0, y1, y2, y3));
  return (Math.max(0, across) * Math.max(0, down)) / Math.max(1, width * height);
}

/**
 * Samples a page in one `runPageContents` pass: counts visible on-page letters and glyphs
 * without one (each up to `letterCap`) and checks whether a full-page opaque picture covers the page's text (a scan). Avoids building
 * full structured text with images and vectors during PDF cold-open.
 */
export function samplePageCoverage(mupdf: Mupdf, page: Page | PDFPage, letterCap: number): PageCoverageSample {
  const [x0, y0, x1, y1] = page.getBounds();
  const width = x1 - x0;
  const height = y1 - y0;
  let covered = false;
  let glyphsOver = 0;
  let letters = 0;
  let nameless = 0;

  const walkVisible = (text: Text, ctm: Matrix): void => {
    try {
      text.walk({
        showGlyph(_font, trm, gid, unicode): void {
          glyphsOver++;
          const isNameless = unicode === NAMELESS && gid > 0;
          if (isNameless ? nameless >= letterCap : letters >= letterCap || unicode <= 0) return;
          const x = trm[4] * ctm[0] + trm[5] * ctm[2] + ctm[4];
          const y = trm[4] * ctm[1] + trm[5] * ctm[3] + ctm[5];
          if (x < 0 || y < 0 || x > width || y > height) return;
          if (isNameless) nameless++;
          else if (isLetterCode(unicode)) letters++;
        },
      });
    } finally {
      text.destroy();
    }
  };

  const device = new mupdf.Device({
    fillText(text: Text, ctm: Matrix, colorspace: ColorSpace): void {
      colorspace.destroy();
      walkVisible(text, ctm);
    },
    strokeText(text: Text, stroke: StrokeState, ctm: Matrix, colorspace: ColorSpace): void {
      colorspace.destroy();
      stroke.destroy();
      walkVisible(text, ctm);
    },
    fillImage(image: Image, ctm: Matrix, alpha: number): void {
      try {
        if (alpha < 1 || coveredShare(ctm, width, height) < COVERS) return;
        const mask = maskOfImage(image);
        if (mask) {
          mask.destroy();
          return;
        }
        covered = true;
        glyphsOver = 0;
      } finally {
        image.destroy();
      }
    },
  });
  try {
    // Page contents alone, in page space: annotations are no part of a scan.
    page.runPageContents(device, mupdf.Matrix.translate(-x0, -y0));
    device.close();
  } finally {
    device.destroy();
  }
  return { letters, nameless, scanned: covered && glyphsOver < FEW_GLYPHS };
}

export function isScannedPage(mupdf: Mupdf, page: Page | PDFPage): boolean {
  return samplePageCoverage(mupdf, page, 0).scanned;
}
