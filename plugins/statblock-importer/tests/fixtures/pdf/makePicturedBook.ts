import { PDFDocument } from 'pdf-lib';
import { loadMupdf } from '../../../src/source/mupdfLoader';
import { openMupdf } from '../../../src/source/mupdfSource';
import { encodePng } from './png';

/** A page of a made book: as it is, or as a picture of itself with no text, as a scanned page bound into a book is. */
export interface BoundPage {
  readonly bytes: Uint8Array;
  readonly page: number;
  readonly pictured?: true;
}

/** Pixels per point a pictured page is drawn at: what a scan at 200 dpi has. */
const SCALE = 200 / 72;

/** The pages given, in their order, bound into one PDF. */
export async function makePicturedBook(pages: readonly BoundPage[]): Promise<Uint8Array> {
  const { mupdf } = await loadMupdf();
  const bound = await PDFDocument.create();
  for (const { bytes, page, pictured } of pages) {
    if (!pictured) {
      const [copy] = await bound.copyPages(await PDFDocument.load(bytes), [page]);
      if (copy) bound.addPage(copy);
      continue;
    }
    const opened = openMupdf(mupdf, { bytes, sha256: 'made' });
    if (opened.kind !== 'opened') throw new Error('The made book did not open.');
    const drawn = opened.source.renderPage(page, SCALE);
    opened.source.close();
    const [width, height] = [drawn.width / SCALE, drawn.height / SCALE];
    const picture = await bound.embedPng(encodePng(drawn.width, drawn.height, new Uint8Array(drawn.rgba.buffer, drawn.rgba.byteOffset, drawn.rgba.byteLength), 4));
    // Without its transparency the picture covers what lies under it, as a scan does.
    bound.addPage([width, height]).drawImage(picture, { x: 0, y: 0, width, height });
  }
  return bound.save({ useObjectStreams: false });
}
