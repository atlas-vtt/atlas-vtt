import type { Document } from 'mupdf';
import type { Mupdf } from './mupdfLoader';

/**
 * The labels a PDF gives its pages (its `/PageLabels`: roman numerals, prefixes, numbering started anew), one per page
 * of the file; `null` where the PDF gives none, which MuPDF would answer with the file's count. A page is loaded for
 * its label alone: nothing of it is drawn or read.
 */
export function readPageLabels(mupdf: Mupdf, doc: Document): string[] | null {
  if (!(doc instanceof mupdf.PDFDocument)) return null;
  const trailer = doc.getTrailer();
  const root = trailer.get('Root');
  const labels = root.get('PageLabels');
  try {
    if (!labels.isDictionary()) return null;
  } finally {
    if (!labels.isNull()) labels.destroy();
    if (!root.isNull()) root.destroy();
    if (!trailer.isNull()) trailer.destroy();
  }
  return Array.from({ length: doc.countPages() }, (_, index) => {
    const page = doc.loadPage(index);
    try {
      return page.getLabel();
    } finally {
      page.destroy();
    }
  });
}
