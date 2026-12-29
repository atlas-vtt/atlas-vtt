import type { OwnReading } from '../../ownSchema/bookSchemaRecord';
import type { ReadingProfile } from '../../profiles/profileTypes';
import type { OcrTextJson } from '../../textReader/ocr/ocrText';
import type { TextBookRequest, TextStep } from '../../textReader/readTextBook';
import { WorkerTaskError } from '../../worker/protocol';
import type { ReaderStamp, ReadInto, TextStatblockReader } from '../reading/statblockReader';
import type { FitTemplate } from '../templateFit';

/**
 * The reader of a Book whose pages carry text: the PDF worker that holds the Book open reads it in
 * one request (`../../textReader/readTextBook.ts`), in the layout a reading profile knows or else by
 * what the Book prints, and leaves a Book in whose text it finds no statblock to the scan reader where some of its
 * pages are pictures. Its reading runs
 * through in one go and keeps no checkpoint: a stopped one begins again, as it takes seconds where
 * the recogniser takes minutes. It also teaches a Book: each step reads the Book again through what
 * the user's boxes and answers taught, on the lines the worker keeps of its last reading. A scanned Book is read and
 * taught the same way from the pages our recogniser read, handed in as `ocr`.
 */

export interface TextSources {
  /** Atlas's built-in templates and the vault's: each kind of statblock is read into the one that reads most of it. */
  readonly templates: () => Promise<readonly FitTemplate[]>;
  /** The vault's reading profiles and the shipped ones. */
  readonly profiles: () => Promise<readonly ReadingProfile[]>;
}

/** Raised whenever the text is read otherwise. */
const TEXT_VERSION = 3;
const STAMP: ReaderStamp = { reader: 'text', version: TEXT_VERSION };

/** The page the reading is on, its two passes over the pages counted as one reading of the Book. */
function shownPage(step: Extract<TextStep, { page: number }>, total: number): number {
  return Math.floor(((step.pass === 'analyse' ? total : 0) + step.page) / 2);
}

/** How often a Book is read again after the worker was started again, before its reading fails. */
const MAX_RESTARTS = 5;

/**
 * Asks the worker for something it does by laying the Book out (`ask`, with the pages to pass over): a page that hangs or
 * crashes the worker is passed over and it is asked again without it; one cut off by another task's failure is asked
 * again as it was; anything else, a page passed over failing again, or too many restarts fails.
 */
async function withRestarts<T>(ask: (skip: readonly number[], onProgress: (step: TextStep) => void) => Promise<T>, onStep: (step: TextStep) => void = () => undefined): Promise<T> {
  const skip: number[] = [];
  for (let restarts = 0; ; restarts++) {
    const at: { page: number | null } = { page: null };
    try {
      return await ask([...skip], (step) => {
        at.page = step.pass === 'book' ? null : step.page;
        onStep(step);
      });
    } catch (error: unknown) {
      if (!(error instanceof WorkerTaskError) || restarts >= MAX_RESTARTS) throw error;
      if (error.kind === 'interrupted') continue;
      if (at.page === null || skip.includes(at.page) || (error.kind !== 'hung' && error.kind !== 'crashed')) throw error;
      skip.push(at.page);
    }
  }
}

/** The templates the Book is read into: those `only` names that the vault has, else every template; `ocr`: the pages our recogniser read, in place of the PDF's text; `own`: how the Book is read by its own print. */
async function requestOf(sources: TextSources, only: ReadInto, ocr: OcrTextJson | null, own: OwnReading | null): Promise<Omit<TextBookRequest, 'skip'>> {
  const profiles = await sources.profiles();
  const offered = await sources.templates();
  const chosen = only ? offered.filter((template) => only.includes(template.id)) : [];
  const templates = (chosen.length > 0 ? chosen : offered).map((template) => ({ json: template.raw }));
  return { profiles, templates, ...(ocr ? { ocr } : {}), ...(own ? { own } : {}) };
}

export function createTextReader(sources: TextSources): TextStatblockReader {
  return {
    version: TEXT_VERSION,
    async read(pages, signal, progress, only, ocr = null, own = null) {
      try {
        const request = await requestOf(sources, only, ocr, own);
        const total = pages.pageCount();
        const { read, skipped } = await withRestarts(
          (skip, onProgress) => pages.worker.call({ method: 'read-text', ...request, skip }, { signal, onProgress }),
          (step) => {
            if (step.pass !== 'book') progress.onPage(shownPage(step, total));
          },
        );
        for (const page of skipped) if (!pages.skipped.includes(page)) pages.skipped.push(page);
        return read && { reader: STAMP, template: read.template, statblocks: read.statblocks, ...(read.schema ? { schema: read.schema } : {}), complete: true };
      } catch (error: unknown) {
        if (signal.aborted) return { reader: STAMP, template: null, statblocks: [], complete: false };
        throw error;
      }
    },
    async teach(pages, teaching, signal, only, ocr = null, own = null) {
      const request = await requestOf(sources, only, ocr, own);
      return withRestarts((skip, onProgress) => pages.worker.call({ method: 'teach-text', teaching, ...request, skip }, { signal, onProgress }));
    },
  };
}
