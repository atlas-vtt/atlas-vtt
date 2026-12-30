import { PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from 'pdf-lib';

/** The book with its fonts' own word on which letter each glyph is taken out, as some makers of PDFs leave it out. */
export async function makeLetterlessBook(bytes: Uint8Array): Promise<Uint8Array> {
  const book = await PDFDocument.load(bytes);
  let taken = 0;
  for (const [, object] of book.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || object instanceof PDFStream || !(object.get(PDFName.of('ToUnicode')) instanceof PDFRef)) continue;
    object.delete(PDFName.of('ToUnicode'));
    taken++;
  }
  if (taken === 0) throw new Error('No font of the book says its letters.');
  return book.save({ useObjectStreams: false });
}
