import type { BookDraft, DraftStatblock } from '../../src/scanJob/book/bookDraft';
import type { ExtractionState } from '../../src/extract/extractionState';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import type { ReaderPages, TextStatblockReader } from '../../src/scanJob/reading/statblockReader';
import { createTextReader } from '../../src/scanJob/text/textReader';
import type { DrawnStatblock } from '../fixtures/pdf/makeTextBook';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { makeExtraction, settled, type ExtractionOptions, type MadeExtraction } from '../scanJob/scanJobFixtures';
import { textPages } from '../scanJob/textBooks';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';

/** An Extraction of a real PDF: our worker's code and our text reader, with the profiles and templates Atlas Books ships. */

/** The text reader over `pages`, whatever pages the Extraction's stand-in document hands it. */
export function readerOver(pages: ReaderPages): TextStatblockReader {
  const reader = createTextReader({ templates: () => Promise.resolve(templatesFrom([])), profiles: () => Promise.resolve(BUILT_IN_PROFILES) });
  return { version: reader.version, read: (_pages, ...rest) => reader.read(pages, ...rest), teach: (_pages, ...rest) => reader.teach(pages, ...rest) };
}

export interface OwnBook extends MadeExtraction {
  readonly draft: () => BookDraft;
  readonly named: (name: string) => DraftStatblock;
  /** Resolves once the step asked for last is read. */
  readonly read: () => Promise<ExtractionState>;
}

export async function extractionOf(bytes: Uint8Array, options: ExtractionOptions = {}): Promise<OwnBook> {
  const { pages, info } = await textPages(bytes);
  const made = makeExtraction([], info.pageCount, { ...options, text: readerOver(pages) });
  const draft = (): BookDraft => {
    const { draft: own } = made.extraction.store.getState();
    if (!own) throw new Error('The book is not open.');
    return own;
  };
  return {
    ...made,
    draft,
    named: (name) => {
      const statblock = draft().statblocks.find(({ fields }) => fields.name === name);
      if (!statblock) throw new Error(`No statblock is named "${name}".`);
      return statblock;
    },
    read: () => settled(made.extraction, ({ teach: { state } }) => state.step > 0 && state.phase.kind !== 'reading'),
  };
}

/** The book read through and open. */
export async function openedBook(bytes: Uint8Array, options: ExtractionOptions = {}): Promise<OwnBook> {
  const book = await extractionOf(bytes, options);
  book.extraction.goOn();
  await settled(book.extraction, ({ draft, phase }) => draft !== null || phase.kind === 'failed');
  return book;
}

/** A box drawn around a statblock of a made book, a little outside its letters. */
export const boxAround = ({ page, box: [left, top, right, bottom] }: DrawnStatblock): BoxedStatblock => ({ parts: [{ page, rect: [left - 3, top - 3, right + 3, bottom + 3] }] });
