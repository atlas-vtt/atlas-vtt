import type { DraftPdf } from '../../book/pdfRecord';
import type { ExtractionState } from '../../extract/extractionState';
import type { BookSchema, OwnReading } from '../../ownSchema/bookSchemaRecord';
import type { ReadStatblock } from '../scanJobTypes';
import { resumableWith, standsWith, type KeptReading } from './keptReading';
import type { RoutedReader } from './readingRoute';
import type { ReaderPages, ReaderProgress, ReaderStamp, ReadingCheckpoint, ReadingOutcome, ReadInto } from './statblockReader';
import type { BookFiles } from '../../store/bookFiles';

/**
 * A book's reading as its job runs it, so the book is read once: the reader goes on from where a
 * reading of the book stopped, in this session or kept from an earlier one, and what it reads is kept
 * on disk, now and then while it reads, at once when it stops, and whole once it ends. A reading
 * going on starts from the statblocks of the pages before (`resumed`), which the job shows at once.
 */

/** How long a reading goes between keeping what it read so far: each time the whole checkpoint is written. */
export const KEEP_EVERY_MS = 30_000;

export interface BookReadingDeps {
  readonly reader: RoutedReader;
  readonly files: Pick<BookFiles<KeptReading>, 'write'>;
  readonly pdf: DraftPdf;
  /** What was kept of the book's reading before this session; one that no longer stands for the book (`standsWith`) is passed over. */
  readonly kept: KeptReading | null;
  readonly now?: () => number;
  readonly keepEveryMs?: number;
}

/** What a reading that has not ended read: enough to go on from it. */
interface ReadSoFar {
  readonly checkpoint: () => ReadingCheckpoint;
  readonly statblocks: readonly ReadStatblock[];
  readonly skipped: readonly number[];
}

/** Where the next reading begins: on from where one stopped, with what was read of the pages before. */
export interface Resumed {
  /** The page, counted from 1, it goes on from. */
  readonly page: number;
  readonly statblocks: readonly ReadStatblock[];
  readonly skippedPages: readonly number[];
}

/** `make`'s value, made the first time it is asked for: a checkpoint copies the words of every page read. */
function once<T>(make: () => T): () => T {
  let made: { readonly value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

export class BookReading {
  private soFar: ReadSoFar | null;
  private closed = false;
  private readonly now: () => number;
  private readonly kept: KeptReading | null;
  private bookTemplate: string | null;
  private by: ReaderStamp['reader'] | null;
  private whole: readonly ReadStatblock[] | null;
  private made: BookSchema | null;

  constructor(private readonly deps: BookReadingDeps) {
    this.now = deps.now ?? Date.now;
    const { stamps, partial } = deps.reader;
    // A reading stopped by a reader this Book is no longer read by begins again.
    const kept = deps.kept && (partial !== null || deps.kept.progress.kind === 'complete') && standsWith(deps.kept, stamps) ? deps.kept : null;
    const checkpoint = kept && partial ? resumableWith(kept, partial.reader) : null;
    this.kept = kept;
    this.bookTemplate = kept?.template ?? null;
    this.by = kept?.reader.reader ?? null;
    this.whole = kept?.progress.kind === 'complete' ? kept.statblocks : null;
    this.made = kept?.schema ?? null;
    this.soFar = kept && checkpoint ? { checkpoint: () => checkpoint, statblocks: kept.statblocks, skipped: kept.skippedPages } : null;
  }

  /** The template the Book's statblocks are keyed for where they name none of their own, as last read; null before a reading. */
  get template(): string | null {
    return this.bookTemplate;
  }

  /** The Statblock reader that last read the Book, as its stamp says; null before a reading, or where none was kept that stands. */
  get readBy(): ReaderStamp['reader'] | null {
    return this.by;
  }

  /** The templates its last reading made of the Book itself; null where it was read into the vault's. */
  get schema(): BookSchema | null {
    return this.made;
  }

  /** The statblocks of the Book's last whole reading, kept or made in this session; null before one. */
  get statblocks(): readonly ReadStatblock[] | null {
    return this.whole;
  }

  /** The first state where the book was read before: read, or stopped where its reading stopped. */
  firstState(initial: ExtractionState, pageCount: number): ExtractionState {
    const { kept } = this;
    if (!kept) return initial;
    const read = { ...initial, statblocks: kept.statblocks, skippedPages: kept.skippedPages };
    if (kept.progress.kind === 'partial') return { ...read, phase: { kind: 'stopped', page: kept.progress.checkpoint.nextPage + 1, total: pageCount } };
    return { ...read, phase: { kind: 'read' } };
  }

  /** Where the next reading goes on from; `null` where it begins at the first page. */
  get resumed(): Resumed | null {
    const start = this.start();
    return start && { page: start.from.nextPage + 1, statblocks: start.statblocks, skippedPages: start.skipped };
  }

  /** The page, counted from 1, the next reading goes on from; `null` where it begins at the first. */
  get resumesAt(): number | null {
    return this.resumed?.page ?? null;
  }

  /** The next reading begins at the first page, past what was read before. */
  restart(): void {
    this.soFar = null;
  }

  /** Nothing more is written: the book is forgotten. */
  close(): void {
    this.closed = true;
  }

  /** Reads the book, or on from where it stopped, into the templates `only` names; a stopped or failed reading is kept to go on from. */
  async read(pages: ReaderPages, signal: AbortSignal, progress: ReaderProgress, only: ReadInto, own: OwnReading | null = null): Promise<ReadingOutcome> {
    const start = this.start();
    const from = start?.from ?? null;
    let found = start?.statblocks ?? [];
    pages.skipped.push(...(start?.skipped ?? []).filter((page) => !pages.skipped.includes(page)));
    let kept = this.now();
    const keepSoFar = (statblocks: readonly ReadStatblock[]): void => {
      if (!this.soFar) return;
      this.soFar = { ...this.soFar, statblocks, skipped: [...pages.skipped] };
      void this.keepPartial(this.soFar);
    };
    try {
      const outcome = await this.deps.reader.read(pages, signal, {
        onPage: (page) => progress.onPage(page),
        onFound: (page, statblocks) => {
          found = [...found.filter((statblock) => statblock.page !== page), ...statblocks];
          progress.onFound(page, statblocks);
        },
        onPageDone: (checkpoint) => {
          this.soFar = { checkpoint: once(checkpoint), statblocks: found, skipped: [...pages.skipped] };
          if (this.now() - kept < (this.deps.keepEveryMs ?? KEEP_EVERY_MS)) return;
          kept = this.now();
          void this.keepPartial(this.soFar);
        },
      }, from, only, own);
      this.bookTemplate = outcome.template;
      this.by = outcome.reader.reader;
      this.made = outcome.schema ?? null;
      if (!outcome.complete) {
        keepSoFar(outcome.statblocks);
        return outcome;
      }
      this.soFar = null;
      this.whole = outcome.statblocks;
      await this.keep({ reader: outcome.reader, template: outcome.template, statblocks: outcome.statblocks, ...(outcome.schema ? { schema: outcome.schema } : {}), skippedPages: [...pages.skipped].sort((a, b) => a - b), progress: { kind: 'complete' } });
      return outcome;
    } catch (error: unknown) {
      keepSoFar(found);
      throw error;
    }
  }

  /** The checkpoint the next reading goes on from, with what was read and skipped before its page. */
  private start(): { readonly from: ReadingCheckpoint; readonly statblocks: readonly ReadStatblock[]; readonly skipped: readonly number[] } | null {
    const before = this.soFar;
    if (!before) return null;
    const from = before.checkpoint();
    return { from, statblocks: before.statblocks.filter((statblock) => statblock.page < from.nextPage), skipped: before.skipped.filter((page) => page < from.nextPage) };
  }

  private keepPartial({ checkpoint, statblocks, skipped }: ReadSoFar): Promise<void> {
    const { partial } = this.deps.reader;
    if (!partial) return Promise.resolve();
    const taken = checkpoint();
    return this.keep({ ...partial, statblocks, skippedPages: skipped.filter((page) => page < taken.nextPage).sort((a, b) => a - b), progress: { kind: 'partial', checkpoint: taken } });
  }

  private async keep(reading: Omit<KeptReading, 'version' | 'pdf'>): Promise<void> {
    if (this.closed) return;
    try {
      await this.deps.files.write({ version: 1, pdf: this.deps.pdf, ...reading });
    } catch (error: unknown) {
      console.error('[Atlas Books] The reading could not be kept', error);
    }
  }
}
