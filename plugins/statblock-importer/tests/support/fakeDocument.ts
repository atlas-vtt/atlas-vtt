import type { PdfDocument } from '../../src/book/pdfDocument';
import type { ReaderPages } from '../../src/scanJob/reading/statblockReader';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import type { PageBitmap } from '../../src/worker/protocol';

/** A book's PDF document in memory: every page a white pixel without text or links, every picture the same few bytes. */
export interface FakeDocument extends PdfDocument {
  /** How often it was let rest. */
  rests: number;
  closed: boolean;
}

const pixel = (): PageBitmap => ({ width: 1, height: 1, bitmap: null, rgba: new Uint8ClampedArray([255, 255, 255, 255]) });
const png = (): Promise<ArrayBuffer> => Promise.resolve(new Uint8Array([112, 110, 103]).buffer);

/** The pages as a reader gets them: blank, without a text layer, and no worker to ask for more. */
function blankPages(info: PdfDocInfo, size: PdfDocument['pageSize']): ReaderPages {
  return {
    worker: { call: () => Promise.reject(new Error('The pages in memory have no worker.')) },
    skipped: [],
    pageCount: () => info.pageCount,
    pageSize: (page) => ({ ...size(page) }),
    layerLines: () => Promise.resolve([]),
    renderGray: (_page, width) => Promise.resolve({ width, height: 1, data: new Uint8Array(width).fill(255) }),
  };
}

export function fakeDocument(info: PdfDocInfo): FakeDocument {
  const pageSize = (page: number): { readonly width: number; readonly height: number } => ({ width: info.pages[page]?.width ?? 0, height: info.pages[page]?.height ?? 0 });
  const document: FakeDocument = {
    info,
    rests: 0,
    closed: false,
    pageSize,
    pageImage: () => Promise.resolve(pixel()),
    regionImage: () => Promise.resolve(pixel()),
    cachedPageImage: () => null,
    picture: png,
    pagePicture: png,
    pageText: () => Promise.resolve([]),
    readerPage: () => Promise.resolve({ lines: [], links: [], toPage: null }),
    // The real document waits for its worker before it hands the pages on.
    readPages: async (_signal, _helpers, use) => use(await Promise.resolve(blankPages(info, pageSize))),
    rest: () => {
      document.rests++;
    },
    close: () => {
      document.closed = true;
    },
  };
  return document;
}
