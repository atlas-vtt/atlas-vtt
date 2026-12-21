import { readFileSync } from 'node:fs';
import type { ScanSource } from '../../src/scan/scanBook';
import { LAYER_STEXT_OPTIONS, walkLayerLines } from '../../src/source/mupdfLayer';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { renderPageGray } from '../../src/source/mupdfRender';

/** A PDF's pages for the scan reader, read with MuPDF in this thread: for tests and measurements under Node. */
export interface MupdfScanSource extends ScanSource {
  close(): void;
}

export async function openMupdfScanSource(file: string): Promise<MupdfScanSource> {
  const { mupdf } = await loadMupdf();
  const document = mupdf.Document.openDocument(readFileSync(file), 'application/pdf');
  const pages = document.countPages();
  return {
    pageCount: () => pages,
    pageSize: (index) => {
      const page = document.loadPage(index);
      try {
        const [x0, y0, x1, y1] = page.getBounds();
        return { width: x1 - x0, height: y1 - y0 };
      } finally {
        page.destroy();
      }
    },
    layerLines: (index) => {
      const page = document.loadPage(index);
      try {
        const text = page.toStructuredText(LAYER_STEXT_OPTIONS);
        try {
          return Promise.resolve(walkLayerLines(text));
        } finally {
          text.destroy();
        }
      } finally {
        page.destroy();
      }
    },
    renderGray: (index, width) => {
      const page = document.loadPage(index);
      try {
        return Promise.resolve(renderPageGray(mupdf, page, width));
      } finally {
        page.destroy();
      }
    },
    close: () => document.destroy(),
  };
}
