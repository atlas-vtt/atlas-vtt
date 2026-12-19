import { createStore, type StoreApi } from 'zustand/vanilla';
import { Autosave, type AutosaveTarget } from '../store/autosave';
import { readerReducer, type ReaderAction } from './readerRecord';
import type { ReaderPage, ReaderRecord } from './readerTypes';

/** Pages whose text and links are kept at once; the reader shows two and the ones beside them. */
const KEPT_PAGES = 12;

export interface BookReaderDeps {
  readonly files: AutosaveTarget<ReaderRecord>;
  /** A page's text and links, from the PDF's worker. */
  readonly page: (page: number) => Promise<ReaderPage>;
}

/**
 * A book as it is read: its record, changed only through the record's reducer and written a moment after each change,
 * and its pages' text and links, read from the worker once and kept for the pages near the one shown. A page that could
 * not be read is asked for again next time. Once closed it takes no change.
 */
export class BookReader {
  readonly store: StoreApi<ReaderRecord>;
  private readonly autosave: Autosave<ReaderRecord>;
  private readonly pages = new Map<number, Promise<ReaderPage>>();
  private closed = false;

  constructor(record: ReaderRecord, private readonly deps: BookReaderDeps) {
    this.store = createStore<ReaderRecord>()(() => record);
    this.autosave = new Autosave(deps.files, 'reader record');
  }

  edit(action: ReaderAction): void {
    const record = this.store.getState();
    if (this.closed) return;
    const next = readerReducer(record, action);
    if (next === record) return;
    this.store.setState(next, true);
    this.autosave.schedule(next);
  }

  page(index: number): Promise<ReaderPage> {
    const kept = this.pages.get(index);
    if (kept) {
      // The page goes to the end of the line of pages kept.
      this.pages.delete(index);
      this.pages.set(index, kept);
      return kept;
    }
    const read = this.deps.page(index).catch((error: unknown) => {
      this.pages.delete(index);
      throw error;
    });
    this.pages.set(index, read);
    if (this.pages.size > KEPT_PAGES) {
      const oldest = this.pages.keys().next().value;
      if (oldest !== undefined) this.pages.delete(oldest);
    }
    return read;
  }

  /** Writes what waits now, rather than a moment after the last change, and goes on taking changes. */
  save(): Promise<void> {
    return this.autosave.flush();
  }

  /** Writes what waits and takes no change after. */
  close(): Promise<void> {
    this.closed = true;
    this.pages.clear();
    return this.autosave.flush();
  }

  /** Removes the record's file, after any write under way, and takes no change after. */
  forget(sha256: string): Promise<void> {
    this.closed = true;
    this.pages.clear();
    return this.autosave.remove(sha256);
  }
}
