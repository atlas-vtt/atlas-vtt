import { parseKnownPdf, type KnownPdf } from '../library/knownPdfs';
import { seenPdf, type DraftPdf } from '../book/pdfRecord';
import { sameChoice, type SystemChoice } from '../extract/bookSystem';
import type { BookDraft } from '../scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../scanJob/book/draftParse';
import { cutsFile } from '../scanJob/book/keptCuts';
import { keptReadingFile, parseKeptReading, type KeptReading } from '../scanJob/reading/keptReading';
import { parseReaderRecord, readerFile } from '../read/readerRecord';
import type { KeptTeaching } from '../teach/bookTeaching';
import { parseTeaching, teachingFile } from '../teach/teachingParse';
import type { ReaderRecord } from '../read/readerTypes';
import { catalogueText, draftProgress, parseCatalogue, readingProgress, sameProgress, type BookEntry } from './bookEntry';
import { BookFiles, CoverFiles, setAsideUnreadable, writeWhole, type BookAdapter, type Disk } from './bookFiles';
import { KeyedQueue } from './keyedQueue';
import { NoteOrigins } from './noteOrigins';
import { RecognitionFiles } from './recognitionFiles';
import { reconcileStore } from './reconcileStore';
import { SearchIndexFiles } from './searchIndexFiles';

/**
 * Every file the importer keeps of its books, in the plugin's folder: a book's draft, reading, reader record, PDF
 * summary, cover, what the user taught of its layout and what our recogniser read of its scanned pages, each in its folder under the PDF's hash, and one entry per book in `books.json`, which the library
 * lists without opening a book's files. An entry follows what is written of its book. On load the entries are checked
 * against the folders: a book with files and no entry (an install from before the entries, or a crash before its entry
 * was kept) gets one made from its files, and an entry whose files are all gone goes.
 */

const CATALOGUE = 'books.json';
/**
 * The entries are written with when a book was worked on at most this often: a Reading moves the time on every page and
 * a Draft on every edit. The last time is written once the wait is over; any other change writes it at once.
 */
export const WORKED_WRITE_EVERY_MS = 5_000;

/** A book's file that holds the user's work, which is set aside where it cannot be read (`BookFiles.open`). */
export type SetAsidePart = 'draft' | 'reader';

/** What the user is told of a book's files that hold their work. */
export interface StoreNotices {
  /** A file that could not be read as the book opened, and was set aside. */
  readonly setAside?: (pdf: DraftPdf, part: SetAsidePart) => void;
  /** A file that could not be written, however often it was tried: once per book. */
  readonly unwritten?: (sha256: string) => void;
}

export class BookStore {
  readonly drafts: BookFiles<BookDraft>;
  readonly readings: BookFiles<KeptReading>;
  readonly readers: BookFiles<ReaderRecord>;
  readonly pdfs: BookFiles<KnownPdf>;
  readonly teachings: BookFiles<KeptTeaching>;
  readonly covers: CoverFiles;
  /** What our recogniser read of a scanned book's pages. */
  readonly recognitions: RecognitionFiles;
  /** Per-book cached text search indexes (derived cache, rebuilt if unreadable or outdated). */
  readonly searchIndexes: SearchIndexFiles;
  /** Where in which book the statblocks of the imported notes are printed; it stays as a book is forgotten. */
  readonly origins: NoteOrigins;
  private readonly disk: Disk;
  private entries: ReadonlyMap<string, BookEntry> = new Map();
  private loading: Promise<boolean> | null = null;
  private loaded = false;
  private queued: Promise<void> | null = null;
  private inFlight: Promise<void> | null = null;
  private dirty = false;
  private savedAt = 0;
  private later: number | null = null;
  private closed = false;
  private readonly listeners = new Set<() => void>();

  constructor(adapter: BookAdapter, private readonly dir: string, notices: StoreNotices = {}) {
    const disk: Disk = { adapter, queue: new KeyedQueue(), ensuredDirs: new Set() };
    this.disk = disk;
    const told = new Set<string>();
    const unwritten = (sha256: string): void => {
      if (told.has(sha256)) return;
      told.add(sha256);
      notices.unwritten?.(sha256);
    };
    const setAside = (pdf: DraftPdf, part: SetAsidePart): void => notices.setAside?.(pdf, part);
    this.drafts = new BookFiles(disk, `${dir}/drafts`, { kind: 'draft', parse: parseDraft, hashOf: (draft) => draft.pdf.sha256, file: draftFile, apart: { dir: `${dir}/cuts`, of: cutsFile }, setAside: (pdf) => setAside(pdf, 'draft'), unwritten }, (draft, worked) => {
      const progress = draftProgress(draft);
      const alreadyLoaded = this.loaded;
      return this.change(draft.pdf.sha256, (entry) => (
        entry && !worked && sameProgress(entry.progress, progress)
          ? entry
          : { ...(entry ?? this.newEntry(draft.pdf, draft.collectionId)), progress, workedAt: worked || !entry ? Date.now() : entry.workedAt }
      ), (before) => (alreadyLoaded && before && sameProgress(before.progress, progress) ? 'soon' : 'now'));
    });
    this.readings = new BookFiles(disk, `${dir}/readings`, { kind: 'reading', parse: parseKeptReading, hashOf: (reading) => reading.pdf.sha256, file: keptReadingFile }, (reading) => {
      const alreadyLoaded = this.loaded;
      return this.change(reading.pdf.sha256, (entry) => ({
        ...(entry ?? this.newEntry(reading.pdf, null)),
        progress: readingProgress(reading, entry?.progress ?? null),
        workedAt: Date.now(),
      }), (before) => (alreadyLoaded && before && sameProgress(before.progress, readingProgress(reading, before.progress)) ? 'soon' : 'now'));
    });
    this.readers = new BookFiles(disk, `${dir}/reader`, { kind: 'reader record', parse: parseReaderRecord, hashOf: (record) => record.pdf.sha256, file: readerFile, setAside: (pdf) => setAside(pdf, 'reader'), unwritten }, (record, worked) => {
      const alreadyLoaded = this.loaded;
      return this.change(record.pdf.sha256, (entry) => {
        if (!entry) return this.newEntry(record.pdf, null);
        return worked ? { ...entry, workedAt: Date.now() } : entry;
      }, (before) => (alreadyLoaded && before ? 'soon' : 'now'));
    });
    this.pdfs = new BookFiles(disk, `${dir}/pdfs`, { kind: 'PDF summary', parse: parseKnownPdf, hashOf: (known) => known.info.sha256 });
    this.teachings = new BookFiles<KeptTeaching>(disk, `${dir}/teaching`, {
      kind: 'teaching', parse: (text, sha256) => { const read = parseTeaching(text); return read && { sha256, ...read }; },
      hashOf: (kept) => kept.sha256, file: teachingFile, beside: 'new',
    });
    this.covers = new CoverFiles(disk, `${dir}/covers`);
    this.recognitions = new RecognitionFiles(disk, `${dir}/recognition`);
    this.searchIndexes = new SearchIndexFiles(disk, `${dir}/search`);
    this.origins = new NoteOrigins(disk, dir);
    this.drafts.onWritten((draft) => void this.origins.learn(draft));
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Every book's entry, by its PDF's hash; empty until `load`. */
  readonly getSnapshot = (): ReadonlyMap<string, BookEntry> => this.entries;

  entry(sha256: string): BookEntry | null { return this.entries.get(sha256) ?? null; }

  /**
   * Reads the entries once, checked against the folders, and says whether they could be read; later calls wait for the
   * same reading. Entries that could not be read are not taken as none, which a write would keep over every other book's:
   * the next call reads them again.
   */
  load(): Promise<boolean> {
    this.loading ??= this.reconcile().then(() => {
      this.loaded = true;
      return true;
    }, (error: unknown) => {
      console.error('[Atlas Books] The books could not be read', error);
      this.loading = null;
      return false;
    });
    return this.loading;
  }

  /** The PDF as it was just opened: its name, and its place where it was opened from the vault. */
  seen(pdf: DraftPdf): Promise<void> {
    return this.change(pdf.sha256, (entry) => {
      const seen = entry ? seenPdf(entry.pdf, pdf) : null;
      return entry && seen && seen !== entry.pdf ? { ...entry, pdf: seen } : entry;
    });
  }

  /** The book is added to `collectionId`: a book with no entry yet gets one there, so it is in that collection from the first. */
  enter(pdf: DraftPdf, collectionId: string): Promise<void> { return this.change(pdf.sha256, (entry) => entry ?? this.newEntry(pdf, collectionId)); }

  /** The book was opened: one added and not opened since is new no more. */
  opened(sha256: string): Promise<void> { return this.change(sha256, (entry) => (entry?.openedAt === null ? { ...entry, openedAt: Date.now() } : entry)); }

  /** The book was worked on now: opened, read or edited. Known at once; written within `WORKED_WRITE_EVERY_MS`. */
  worked(sha256: string): Promise<void> {
    const at = Date.now();
    return this.change(sha256, (entry) => (entry && entry.workedAt !== at ? { ...entry, workedAt: at } : entry), 'soon');
  }

  /** The book was opened or interacted with: updates `workedAt` (deferred) and marks an unopened book opened (immediate) in one update. */
  touch(sha256: string): Promise<void> {
    const at = Date.now();
    return this.change(sha256, (entry) => {
      if (!entry) return entry;
      if (entry.openedAt === null) return { ...entry, workedAt: at, openedAt: at };
      return entry.workedAt !== at ? { ...entry, workedAt: at } : entry;
    }, (before) => (before?.openedAt === null ? 'now' : 'soon'));
  }

  /** Whether a deferred change or in-flight write of the catalogue or the notes' origins still waits to reach disk. */
  get hasPending(): boolean { return this.origins.hasPending || this.dirty || this.later !== null || this.inFlight !== null; }

  /** Writes any deferred catalogue change now and resolves once every in-flight write of it and of the notes' origins finishes. */
  async flush(): Promise<void> {
    await this.origins.flush();
    if (this.loading) await this.loading;
    await Promise.resolve();
    if (this.dirty || this.later !== null) await this.save();
    else if (this.inFlight) await this.inFlight;
  }

  /**
   * The importer unloads. What is written before `written` settles (a draft's last edit, a move under way) and a change
   * asked for while the entries were being read still change them; then any deferred or in-flight catalogue write finishes,
   * and nothing changes or is written after.
   */
  async close(written: Promise<unknown>): Promise<void> {
    await written;
    await Promise.all([this.loading, this.origins.close()]);
    await Promise.resolve();
    const last = this.dirty || this.later !== null ? this.save() : this.inFlight ?? Promise.resolve();
    this.closed = true;
    await last;
  }

  /** The book is in `collectionId` now. */
  place(sha256: string, collectionId: string): Promise<void> { return this.change(sha256, (entry) => (entry && entry.collectionId !== collectionId ? { ...entry, collectionId } : entry)); }

  /** The user chose the game system the book is read for. */
  choose(pdf: DraftPdf, system: SystemChoice): Promise<void> {
    return this.change(pdf.sha256, (entry) => {
      const before = entry ?? this.newEntry(pdf, null);
      return sameChoice(before.system, system) ? entry : { ...before, system };
    });
  }

  /** The book's PDF lies at `to`: its entry and every file that records where it lies follow. */
  async moved(sha256: string, to: string): Promise<void> {
    await this.change(sha256, (entry) => (entry && entry.pdf.vaultPath !== to ? { ...entry, pdf: { ...entry.pdf, vaultPath: to } } : entry));
    const at = <T extends { readonly pdf: DraftPdf }>(value: T): T => (value.pdf.vaultPath === to ? value : { ...value, pdf: { ...value.pdf, vaultPath: to } });
    // A kept reading records the path too, but it is read for the place only when its entry is made, and a partial one is tens of MB.
    await Promise.all([
      this.drafts.update(sha256, at),
      this.readers.update(sha256, at),
      this.pdfs.update(sha256, (known) => (known.file.path === to ? known : { ...known, file: { ...known.file, path: to } })),
    ]);
  }

  /** Removes every file of the book, then its entry: a crash between leaves a book the user forgets again, never one forgotten whose files come back. */
  async forget(sha256: string): Promise<void> {
    const folders = [this.drafts, this.readings, this.readers, this.pdfs, this.teachings, this.covers, this.recognitions, this.searchIndexes];
    await this.disk.queue.run(sha256, () => Promise.all(folders.map((files) => files.removeNow(sha256))));
    await this.change(sha256, () => null);
  }

  private newEntry(pdf: DraftPdf, collectionId: string | null): BookEntry {
    const now = Date.now();
    return { pdf, collectionId, addedAt: now, workedAt: now, openedAt: null, progress: { kind: 'unread' } };
  }

  private change(sha256: string, next: (entry: BookEntry | null) => BookEntry | null, when: 'now' | 'soon' | ((before: BookEntry | null) => 'now' | 'soon') = 'now'): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (!this.loaded) return this.load().then((read) => (read ? this.change(sha256, next, when) : undefined));
    const before = this.entries.get(sha256) ?? null;
    const after = next(before);
    if (after === before) return Promise.resolve();
    const entries = new Map(this.entries);
    if (after) entries.set(sha256, after);
    else entries.delete(sha256);
    this.entries = entries;
    this.dirty = true;
    this.tell();
    const cadence = typeof when === 'function' ? when(before) : when;
    return cadence === 'now' ? this.save() : this.saveSoon();
  }

  private saveSoon(): Promise<void> {
    const wait = this.savedAt + WORKED_WRITE_EVERY_MS - Date.now();
    if (wait <= 0) return this.save();
    this.later ??= window.setTimeout(() => void this.save(), wait);
    return Promise.resolve();
  }

  /** Writes the entries as they are once its turn comes, so changes made while a write waits ride on it. */
  private save(): Promise<void> {
    if (this.closed) return this.inFlight ?? Promise.resolve();
    if (this.later !== null) window.clearTimeout(this.later);
    this.later = null;
    this.queued ??= this.disk.queue.run(CATALOGUE, async () => {
      this.queued = null;
      this.dirty = false;
      this.savedAt = Date.now();
      await writeWhole(this.disk.adapter, this.dir, `${this.dir}/${CATALOGUE}`, catalogueText(this.entries), this.disk.ensuredDirs);
    }).catch((error: unknown) => {
      this.dirty = true;
      console.error('[Atlas Books] The books could not be written', error);
    });
    const current = this.queued;
    this.inFlight = current;
    void current.finally(() => {
      if (this.inFlight === current) this.inFlight = null;
    });
    return current;
  }

  private async reconcile(): Promise<void> {
    const { adapter } = this.disk;
    const catalogue = `${this.dir}/${CATALOGUE}`;
    const { entries, kept, changed } = await reconcileStore(adapter, this.dir, catalogue, { drafts: this.drafts, readings: this.readings, readers: this.readers });
    this.entries = entries;
    if (entries.size > 0) this.tell();
    // Remade from the books' files, the catalogue is written over none it could not read: one a newer version wrote keeps what only it knows.
    if (!kept) await this.disk.queue.run(CATALOGUE, () => setAsideUnreadable(adapter, catalogue, parseCatalogue));
    if (changed) await this.save();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
