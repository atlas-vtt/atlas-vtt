import type { Rect } from '../../geometry/rect';
import type { BookSchema, OwnReading } from '../../ownSchema/bookSchemaRecord';
import type { ScanSource } from '../../scan/scanBook';
import type { ScanBox } from '../../scan/scanTypes';
import type { TeachingStep } from '../../teach/bookTeaching';
import type { OcrTextJson } from '../../textReader/ocr/ocrText';
import type { PdfWorkerClient } from '../../worker/PdfWorkerClient';
import type { TeachReply } from '../../worker/protocol';
import type { ReadStatblock } from '../scanJobTypes';

/**
 * The two Statblock readers, in the job's own terms: the job hands in the pages, hears of each page
 * and each statblock as it is read, and gets one Reading outcome whichever reader read the Book. The
 * scan reader recognises pictures of pages (`../scanEngine.ts`), the text reader reads the text of a
 * Book in a layout it knows (`../text/textReader.ts`); which one reads a Book is the route's choice
 * (`readingRoute.ts`). Only they know how.
 */

/**
 * Which Statblock reader read a Book, at which version. A Book with text that the scan reader read
 * names the version of the text reader that knew no layout of it and handed it on, since a later
 * text reader may read that Book itself.
 */
export type ReaderStamp =
  | { readonly reader: 'text'; readonly version: number }
  | { readonly reader: 'scan'; readonly version: number; readonly textVersion?: number };

/** The open PDF as a reader gets it: its pages for the recogniser, and the worker that holds it open, for its text. */
export interface ReaderPages extends ScanSource {
  readonly worker: Pick<PdfWorkerClient, 'call'>;
  /** Zero-based pages handed on blank or passed over. */
  readonly skipped: number[];
}

export interface ReaderProgress {
  /** The reading comes to a page (zero-based), before it looks at it. */
  onPage(page: number): void;
  /** The statblocks of a page as read so far, in place of what was said of that page before; the outcome may still correct them. */
  onFound(page: number, statblocks: readonly ReadStatblock[]): void;
  /** A page and every page before it are read: a reading can go on after it from what `checkpoint` hands back. */
  onPageDone?(checkpoint: () => ReadingCheckpoint): void;
}

/**
 * What a reading needs to go on from the page after the last it finished, as the whole reading would
 * have: the boxes found on the pages before `nextPage`, the words of those pages' text layers, and the
 * widths of the boxes met there. Plain data, so it can be kept as a file. Only the scan reader keeps one.
 */
export interface ReadingCheckpoint {
  readonly nextPage: number;
  readonly boxes: readonly ScanBox[];
  /** Each page's layer words, by page. */
  readonly vocabulary: readonly (readonly [number, readonly (readonly [string, number])[]])[];
  readonly widths: readonly number[];
}

/** One Reading of a Book, as the Statblock reader that really read it hands it on. */
export interface ReadingOutcome {
  readonly reader: ReaderStamp;
  /** The template the statblocks are keyed for where they name none of their own; null where no template reads them. */
  readonly template: string | null;
  readonly statblocks: readonly ReadStatblock[];
  /** The templates made of the Book itself, where it was read by what it prints. */
  readonly schema?: BookSchema;
  /** False when the reading was stopped before the last page. */
  readonly complete: boolean;
}

/** What was read in one box: empty fields where nothing could be. */
export type BoxReading = Pick<ReadStatblock, 'fields' | 'doubts' | 'regions'>;

/** The reader of pictured pages. */
export interface ScanStatblockReader {
  /** Raised whenever it reads the same pages otherwise; a reading is kept with the version that made it. */
  readonly version: number;
  /** The built-in template its statblocks' values are keyed for. */
  readonly template: string;
  /** Reads the book through, or on `from` where an earlier reading stopped; stopping (`signal`) resolves with what was read up to then. */
  read(pages: ReaderPages, signal: AbortSignal, progress: ReaderProgress, from: ReadingCheckpoint | null): Promise<ReadingOutcome>;
  /** Reads the box `rect` (page points) of a zero-based page as one statblock, as a box the reading found is read. */
  readBox(pages: ReaderPages, page: number, rect: Rect, signal: AbortSignal): Promise<BoxReading>;
}

/** The reader of pages with real text, in a layout a reading profile knows or by the rules alone. */
/** The templates a Book is read into, each kind of statblock into the one of them that reads most of it; `null` for every template. */
export type ReadInto = readonly string[] | null;

export interface TextStatblockReader {
  readonly version: number;
  /**
   * Reads the book in one go, keeping no checkpoint, into the templates `only` names; `null` where the rules find no
   * statblock in its text. Stopping (`signal`) resolves with nothing read. `ocr`: the pages our recogniser read, whose
   * text stands in for the PDF's own. `own`: a Book no profile knows is read by what it prints, whatever the templates.
   */
  read(pages: ReaderPages, signal: AbortSignal, progress: Pick<ReaderProgress, 'onPage'>, only: ReadInto, ocr?: OcrTextJson | null, own?: OwnReading | null): Promise<ReadingOutcome | null>;
  /** One step of teaching the Book: what `teaching` taught, and the statblocks found read through it into `only`, as `read` reads them. */
  teach(pages: ReaderPages, teaching: TeachingStep, signal: AbortSignal, only: ReadInto, ocr?: OcrTextJson | null, own?: OwnReading | null): Promise<TeachReply>;
}

export interface StatblockReaders {
  readonly scan: ScanStatblockReader;
  readonly text: TextStatblockReader;
}
