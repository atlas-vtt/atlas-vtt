import type { Document, PDFObject, PDFPage, Page } from 'mupdf';
import type { Rect } from '../geometry/rect';
import type { Mupdf } from './mupdfLoader';
import { toRect } from './mupdfText';
import type { PageSize } from './pdfTypes';

/**
 * Reads every page's display size and MediaBox directly from the PDF `/Pages` tree without
 * loading page resources or annotations. Falls back to `doc.loadPage` for rotated, scaled,
 * non-PDF, or malformed pages.
 */

const MAX_TREE_DEPTH = 64;

export function pageSizeFromPage(page: Page | PDFPage): PageSize {
  const bounds = page.getBounds();
  return { width: bounds[2] - bounds[0], height: bounds[3] - bounds[1], mediaBox: toRect(page.getBounds('MediaBox')) };
}

function release(obj: PDFObject): void {
  if (!obj.isNull()) obj.destroy();
}

function numberAt(obj: PDFObject, index: number): number {
  const item = obj.get(index);
  try {
    return item.asNumber();
  } finally {
    release(item);
  }
}

function normRect(obj: PDFObject | null | undefined): Rect | null {
  if (!obj || !obj.isArray() || obj.length < 4) return null;
  const x0 = numberAt(obj, 0);
  const y0 = numberAt(obj, 1);
  const x1 = numberAt(obj, 2);
  const y1 = numberAt(obj, 3);
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return null;
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

function loadSingleSize(doc: Document, index: number): PageSize {
  const page = doc.loadPage(index);
  try {
    return pageSizeFromPage(page);
  } finally {
    page.destroy();
  }
}

/** Returns all `pageCount` page sizes by walking `/Pages`, or `null` if the caller should fall back to `loadPage`. */
export function fastPdfPageSizes(mupdf: Mupdf, doc: Document, pageCount: number): PageSize[] | null {
  if (!(doc instanceof mupdf.PDFDocument)) return null;
  try {
    const trailer = doc.getTrailer();
    const root = trailer.get('Root');
    const pagesRoot = root.get('Pages');
    try {
      if (!pagesRoot.isDictionary()) return null;
      const out: PageSize[] = [];
      const seen = new Set<number>();

      const walk = (node: PDFObject, inhMedia: Rect | null, inhCrop: Rect | null, inhRot: number, inhUnit: number, depth: number): boolean => {
        if (depth > MAX_TREE_DEPTH || !node.isDictionary()) return false;
        const indirect = node.asIndirect();
        if (indirect > 0) {
          if (seen.has(indirect)) return false;
          seen.add(indirect);
        }
        const mediaObj = node.get('MediaBox');
        const cropObj = node.get('CropBox');
        const rotObj = node.get('Rotate');
        const unitObj = node.get('UserUnit');
        const kids = node.get('Kids');
        try {
          const media = normRect(mediaObj) ?? inhMedia;
          const crop = normRect(cropObj) ?? inhCrop;
          const rot = rotObj.isNumber() ? rotObj.asNumber() : inhRot;
          const unit = unitObj.isNumber() ? unitObj.asNumber() : inhUnit;
          if (kids.isArray()) {
            for (let i = 0; i < kids.length; i++) {
              const kid = kids.get(i);
              try {
                if (!walk(kid, media, crop, rot, unit, depth + 1)) return false;
              } finally {
                release(kid);
              }
            }
            return true;
          }
          const index = out.length;
          const angle = ((Math.round(rot) % 360) + 360) % 360;
          if (!media || angle !== 0 || unit !== 1) {
            out.push(loadSingleSize(doc, index));
            return true;
          }
          const box: Rect = crop
            ? [Math.max(media[0], crop[0]), Math.max(media[1], crop[1]), Math.min(media[2], crop[2]), Math.min(media[3], crop[3])]
            : media;
          if (box[2] <= box[0] || box[3] <= box[1]) {
            out.push(loadSingleSize(doc, index));
            return true;
          }
          // MuPDF page space (unrotated) places (0, 0) at the top-left of CropBox with Y growing down.
          out.push({
            width: box[2] - box[0],
            height: box[3] - box[1],
            mediaBox: [media[0] - box[0], box[3] - media[3], media[2] - box[0], box[3] - media[1]],
          });
          return true;
        } finally {
          release(mediaObj);
          release(cropObj);
          release(rotObj);
          release(unitObj);
          release(kids);
        }
      };

      if (!walk(pagesRoot, null, null, 0, 1, 0) || out.length !== pageCount) return null;
      return out;
    } finally {
      release(pagesRoot);
      release(root);
      release(trailer);
    }
  } catch {
    return null;
  }
}
