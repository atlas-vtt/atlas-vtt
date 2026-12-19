import { createStore, type StoreApi } from 'zustand/vanilla';
import { BookReader } from '../../src/read/BookReader';
import { newReaderRecord } from '../../src/read/readerRecord';
import type { Highlight } from '../../src/read/readerTypes';
import { bookPdf } from '../scanJob/scanFixtures';
import { bookStatus } from '../../src/book/bookStatus';
import type { Extraction } from '../../src/extract/Extraction';
import type { BookSession } from '../../src/book/BookSession';
import { initialExtractionState, type ExtractionState } from '../../src/extract/extractionState';
import type { PdfDocument } from '../../src/book/pdfDocument';
import { drawTokenPicture } from '../../src/tokens/drawTokenPicture';
import { TokenPictures } from '../../src/tokens/TokenPictures';

export interface SessionStandIn {
  readonly session: BookSession;
  /** The extraction's state, which the test sets as the Reading or the Draft would. */
  readonly state: StoreApi<ExtractionState>;
}

/**
 * A session for parts that only follow it: its status comes from `state` as the real session's does, and its
 * extraction is `state` and `extraction` where `extracted`. `fields` are the rest of the session the part reads; `store`
 * stands in for `state` where the test has an extraction's store already.
 */
export function sessionStandIn(fields: Record<string, unknown>, options: { readonly extracted?: boolean; readonly state?: Partial<ExtractionState>; readonly store?: StoreApi<ExtractionState>; readonly extraction?: Record<string, unknown> } = {}): SessionStandIn {
  const fileName = typeof fields['fileName'] === 'string' ? fields['fileName'] : 'Book.pdf';
  const state = options.store ?? createStore<ExtractionState>(() => ({ ...initialExtractionState(fileName, 'Books'), ...options.state }));
  const listeners = new Set<() => void>();
  state.subscribe(() => {
    for (const listener of listeners) listener();
  });
  const extraction = options.extracted === false ? null : ({ store: state, ...options.extraction } as unknown as Extraction);
  const session = {
    fileName,
    // Where the test names no Atlas, there is none.
    atlas: { getSnapshot: () => null, subscribe: () => () => undefined, templates: () => Promise.resolve([]) },
    tokenPictures: new TokenPictures(drawTokenPicture(fields['document'] as Pick<PdfDocument, 'pageImage'>)),
    ...fields,
    extraction,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getStatus: () => bookStatus(state.getState()),
  } as unknown as BookSession;
  return { session, state };
}

/** A book's reader as a session holds it, its record kept in memory only: no page has text, `highlights` are its own. */
export function memoryReader(pageCount: number, highlights: readonly Highlight[] = []): BookReader {
  const record = { ...newReaderRecord(bookPdf('a'.repeat(64), 'Book.pdf', pageCount)), highlights: [...highlights] };
  return new BookReader(record, { files: { write: () => Promise.resolve(), remove: () => Promise.resolve() }, page: () => new Promise(() => undefined) });
}
