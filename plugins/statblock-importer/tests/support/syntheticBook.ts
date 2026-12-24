import { createHash } from 'node:crypto';
import { makeBook, type ExpectedBook } from '../fixtures/pdf/makeBook';
import { buildBookContext, NO_RULES } from '../../src/pipeline/bookContext';
import type { BookContext } from '../../src/pipeline/analysisTypes';
import { summarisePage, type PageSummary } from '../../src/pipeline/summarise';
import { loadMupdf, type Mupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import type { PdfSource } from '../../src/source/PdfSource';

/** The synthetic book, opened with MuPDF in Node and read once per test file. */

export interface OpenBook {
  readonly mupdf: Mupdf;
  readonly bytes: Uint8Array;
  readonly expected: ExpectedBook;
  readonly source: PdfSource;
  readonly summaries: readonly PageSummary[];
  readonly context: BookContext;
}

let book: Promise<OpenBook> | null = null;

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function openSyntheticBook(): Promise<OpenBook> {
  book ??= (async (): Promise<OpenBook> => {
    const [{ mupdf }, { bytes, expected }] = await Promise.all([loadMupdf(), makeBook()]);
    const outcome = openMupdf(mupdf, { bytes, sha256: sha256(bytes) });
    if (outcome.kind !== 'opened') throw new Error(`The synthetic book did not open: ${outcome.kind}`);
    const summaries = Array.from({ length: outcome.source.info().pageCount }, (_, page) => summarisePage(outcome.source.page(page)));
    return { mupdf, bytes, expected, source: outcome.source, summaries, context: buildBookContext(summaries, NO_RULES) };
  })();
  return book;
}
