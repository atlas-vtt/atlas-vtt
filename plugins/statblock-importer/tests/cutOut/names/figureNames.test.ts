import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openPdfDocument, type PdfDocument } from '../../../src/book/pdfDocument';
import { figureNames } from '../../../src/cutOut/names/figureNames';
import { discPicture } from '../../fixtures/pdf/png';
import { withoutCopying } from '../../fixtures/pdf/protect';
import { inPageWorkers } from '../../support/inPageWorkers';

beforeAll(() => { vi.stubGlobal('window', globalThis); });
afterAll(() => { vi.unstubAllGlobals(); });

const rect = [160, 200, 440, 480] as const;

async function book(locked = false): Promise<PdfDocument> {
  const pdf = await PDFDocument.create();
  const picture = await pdf.embedPng(discPicture(32, [20, 120, 45], true));
  const title = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const caption = await pdf.embedFont(StandardFonts.TimesRomanItalic);
  const [cover, portrait, entry, blank] = Array.from({ length: 4 }, () => pdf.addPage([600, 800]));
  for (const page of [cover!, portrait!, blank!]) page.drawImage(picture, { x: 160, y: 320, width: 280, height: 280 });
  cover!.drawText('THE MARSH-', { x: 260, y: 300, size: 10, font: caption });
  cover!.drawText('WALKER', { x: 260, y: 288, size: 10, font: caption });
  portrait!.drawText('“We only come out at night.”', { x: 200, y: 90, size: 10, font: caption });
  // Small capitals switch sizes inside one word.
  entry!.drawText('R', { x: 42, y: 710, size: 24, font: title });
  entry!.drawText('EED FOX', { x: 42 + title.widthOfTextAtSize('R', 24), y: 710, size: 17, font: title });
  entry!.drawText('The reed fox crosses the river on moonlit nights.', { x: 44, y: 670, size: 10 });
  entry!.drawText('Guard 14 | Vigor 3d6 | Pace 8', { x: 44, y: 650, size: 10 });
  const bytes = await pdf.save();
  const file = new Blob([locked ? withoutCopying(bytes) : bytes]);
  const result = await openPdfDocument({
    workers: inPageWorkers(), file: () => Promise.resolve(file), unchanged: () => true, missingFile: 'Missing', sampleText: false,
  });
  if (result?.kind !== 'opened') throw new Error('The test PDF could not be opened.');
  return result.document;
}

/** A square below the entry's text. */
const ENTRY = [60, 200, 260, 400] as const;

describe('figure names through the document worker', () => {
  it('reads small capitals and a caption split across two lines, and names no figure after the page across the gutter', async () => {
    const document = await book();
    const names = figureNames(document);
    try {
      expect(await names.nameFor(0, rect)).toBe('The Marshwalker');
      expect(await names.nameFor(1, rect)).toBeNull();
      expect(await names.nameFor(2, ENTRY)).toBe('Reed Fox');
      expect(await names.nameFor(3, rect)).toBeNull();
    } finally {
      document.close();
    }
    expect(await names.nameFor(0, rect)).toBeNull();
  });

  it('honours the copying restriction at the worker as well as the caller', async () => {
    const document = await book(true);
    try {
      expect(document.info.mayExtract).toBe(false);
      expect(await figureNames(document).nameFor(0, rect)).toBeNull();
      expect(await document.figureName?.(0, rect, null)).toBeNull();
    } finally {
      document.close();
    }
  });
});
