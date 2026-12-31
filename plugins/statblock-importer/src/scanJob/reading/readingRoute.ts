import type { OwnReading } from '../../ownSchema/bookSchemaRecord';
import type { PdfDocInfo } from '../../source/pdfTypes';
import { plainDoubt } from '../doubtKind';
import type { OcrTextJson } from '../../textReader/ocr/ocrText';
import type { PageDrawer } from '../../textReader/ocr/readOcrPage';
import type { PicturedPages } from '../recognition/picturedPages';
import type { TeachReply } from '../../worker/protocol';
import type { TeachingStep } from '../../teach/bookTeaching';
import type { BoxReading, ReaderPages, ReaderStamp, ReadingOutcome, ReadInto, ScanStatblockReader, StatblockReaders, TextStatblockReader } from './statblockReader';

/**
 * Which Statblock reader reads a Book, decided here alone. The PDF's pages choose: a Book whose
 * pages are mostly pictures of pages is the scan reader's, one with text the text reader's, whatever that finds in it:
 * where it finds nothing, the user boxes a statblock. A box on a page of such a Book that is a picture itself is read
 * from the page as our recogniser reads it (`PicturedPages`), never by the scan reader, which knows one game system
 * and pours any print into it. A scanned Book is read by the text
 * reader too, from the pages our recogniser read (`ScanRecognition`): taught always, and read where the
 * scan reader, which knows one game system, finds no statblock in it. Measured on the corpus's two scanned
 * books against an outside truth, the scan reader's first reading has 94-96 % of values right, the
 * recognised text read by the rules 28-63 % (`scanFirst.corpus.test.ts`). Every outcome is stamped by the
 * reader that really read the Book.
 */

/** How a PDF is read: by its text, as scanned pages, or not at all. */
export type ReadingRoute =
  | { readonly kind: 'text' }
  | { readonly kind: 'scan' }
  | { readonly kind: 'refused'; readonly refusal: { readonly kind: 'no-extraction' | 'no-text' } };

/** A PDF is a scan when at least this share of the pages looked at are pictures of pages. */
const SCAN_SHARE = 0.8;

/**
 * Whether the pages are scans: none shows text, or most are one picture with its recognised text
 * invisible or under it (text the text reader would read as if it were printed). Text drawn in fonts
 * that say none of its letters is text: its letters are learned (`letters/alphabet.ts`).
 */
function isScan(info: PdfDocInfo): boolean {
  const { kind, sampled, scanned, unlettered = [] } = info.textCoverage;
  return (kind === 'none' && unlettered.length === 0) || (sampled.length > 0 && (scanned?.length ?? 0) >= SCAN_SHARE * sampled.length);
}

export function readingRoute(info: PdfDocInfo): ReadingRoute {
  if (!info.mayExtract) return { kind: 'refused', refusal: { kind: 'no-extraction' } };
  if (!isScan(info)) return { kind: 'text' };
  return info.pageCount > 0 ? { kind: 'scan' } : { kind: 'refused', refusal: { kind: 'no-text' } };
}

/** What a scanned Book's route needs of our recogniser's reading of its pages. */
export interface ScanRecognition {
  /** Recognises the pages not recognised yet, drawn by `draw`; the whole as JSON, `null` where it was stopped or failed. */
  start(draw: PageDrawer): Promise<OcrTextJson | null>;
  stop(): void;
  /** Every page as recognised; `null` until every page is. */
  json(): OcrTextJson | null;
}

/** A Book's Statblock reader as its route gives it. */
export interface RoutedReader {
  /** The stamps a reading of the Book may carry now: a kept one stamped otherwise was made by another reader or version. */
  readonly stamps: readonly ReaderStamp[];
  /** What a stopped reading is kept as, and a kept one must be to be gone on from: the scan reader's, which alone keeps a checkpoint; `null` for a Book with text. */
  readonly partial: Pick<ReadingOutcome, 'reader' | 'template'> | null;
  /**
   * Reads the Book through, or on from `from`, the text reader into the templates `only` names (the scan reader knows
   * one, and `own` reads a Book no profile knows by what it prints); stopping (`signal`) resolves with what was read up to then.
   */
  read(...args: [...Parameters<StatblockReaders['scan']['read']>, only: ReadInto, own?: OwnReading | null]): Promise<ReadingOutcome>;
  /** Reads a box drawn by hand by itself, on a scanned Book not recognised yet; a box on one with text teaches it (`teach`). */
  readBox(...args: Parameters<StatblockReaders['scan']['readBox']>): Promise<BoxReading>;
  /** One step of teaching the Book by boxes; `null` for a Book of scanned pages that is not recognised (`ScanRecognition`). */
  readonly teach: ((pages: ReaderPages, teaching: TeachingStep, signal: AbortSignal, only: ReadInto, own?: OwnReading | null) => Promise<TeachReply>) | null;
}

const NOT_READ: BoxReading = { fields: {}, doubts: [plainDoubt('box-not-read')] };

/**
 * The scan reader's reading, else, where it finds no statblock, the recognised pages read by the text reader; a
 * recognition stopped with the reading leaves it to go on from, one that failed fails it.
 */
async function readScanned(scan: ScanStatblockReader, text: TextStatblockReader, recognition: ScanRecognition | null, ...[pages, signal, progress, from, only, own]: Parameters<RoutedReader['read']>): Promise<ReadingOutcome> {
  const scanned = await scan.read(pages, signal, progress, from);
  if (!recognition || !scanned.complete || scanned.statblocks.length > 0) return scanned;
  const stop = (): void => recognition.stop();
  signal.addEventListener('abort', stop);
  try {
    const ocr = await recognition.start((page, width) => pages.renderGray(page, width));
    if (!ocr && signal.aborted) return { ...scanned, complete: false };
    if (!ocr) throw new Error(NOT_RECOGNISED);
    return (await text.read(pages, signal, progress, only, ocr, own)) ?? scanned;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

const NOT_RECOGNISED = 'The scanned pages could not be recognised.';

/** The zero-based pages the user's boxes and the statblocks they worked on stand on. */
const pagesOf = ({ boxes, held = [] }: TeachingStep): number[] => [...boxes, ...held].flatMap(({ parts }) => parts.map(({ page }) => page));

/** `reply` with every statblock on a recognised page saying so: its words were read from a picture. */
function fromPictures(reply: TeachReply, pages: ReadonlySet<number>): TeachReply {
  const statblocks = reply.read.statblocks.map((statblock) => (pages.has(statblock.page) && Object.keys(statblock.fields).length > 0 ? { ...statblock, doubts: [plainDoubt('page-pictured'), ...statblock.doubts] } : statblock));
  return { ...reply, read: { ...reply.read, statblocks } };
}

/** `recognition` is a scanned Book's, `pictured` one's with text. */
export function routedReader(route: 'scan' | 'text', { scan, text }: StatblockReaders, recognition: ScanRecognition | null = null, pictured: Pick<PicturedPages, 'of' | 'letters'> | null = null): RoutedReader {
  if (route === 'scan') {
    const partial = { reader: { reader: 'scan', version: scan.version }, template: scan.template } as const;
    return {
      stamps: recognition ? [partial.reader, { reader: 'text', version: text.version }] : [partial.reader],
      partial,
      read: (...args) => readScanned(scan, text, recognition, ...args),
      readBox: (pages, page, rect, signal) => scan.readBox(pages, page, rect, signal),
      teach: recognition && ((pages, teaching, signal, only, own) => {
        const ocr = recognition.json();
        return ocr ? text.teach(pages, teaching, signal, only, ocr, own) : Promise.reject(new Error(NOT_RECOGNISED));
      }),
    };
  }
  const stamp = { reader: 'text', version: text.version } as const;
  return {
    stamps: [stamp],
    partial: null,
    read: async (pages, signal, progress, _from, only, own) => (await text.read(pages, signal, progress, only, await pictured?.letters(pages, signal) ?? null, own)) ?? { reader: stamp, template: null, statblocks: [], complete: true },
    readBox: () => Promise.resolve(NOT_READ),
    teach: async (pages, teaching, signal, only, own) => {
      const read = await pictured?.of(pagesOf(teaching), pages, signal) ?? null;
      const reply = await text.teach(pages, teaching, signal, only, read?.json ?? null, own);
      return read ? fromPictures(reply, read.pictured) : reply;
    },
  };
}
