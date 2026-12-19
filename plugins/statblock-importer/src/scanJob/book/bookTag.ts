import type { Atlas } from '../../atlas/atlas';
import type { DraftPdf } from '../../book/pdfRecord';
import { titleOf } from '../../library/libraryModel';

/**
 * The book's name as Atlas's library shows it, the user's own where they renamed the book there, which the tokens an
 * import makes are tagged with; the PDF's title where Atlas lists no such book.
 */
export async function bookTag(atlas: Atlas | null, pdf: DraftPdf): Promise<string> {
  try {
    const named = (await atlas?.books?.list())?.find((book) => book.id === pdf.sha256)?.name.trim();
    if (named) return named;
  } catch (error: unknown) {
    console.error('[Atlas Statblock Importer] Atlas could not list its books', error);
  }
  return titleOf(pdf.fileName, pdf.vaultPath);
}
