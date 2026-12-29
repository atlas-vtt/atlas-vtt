import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { draftPdfOf } from '../../src/book/pdfRecord';
import { ownReadingOf } from '../../src/extract/ownReading';
import { initialExtractionState } from '../../src/extract/extractionState';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { readingRoute, routedReader } from '../../src/scanJob/reading/readingRoute';
import { createTextReader } from '../../src/scanJob/text/textReader';
import { scanStandIn, textPages, type ScanAsked } from '../scanJob/textBooks';
import { corpusDir } from './corpusBooks';

/**
 * Every test book with text, read as the plugin reads it the first time: whatever is found in it, and however many of
 * its pages are pictures, it stays the text reader's. The books are those of the unknown suite and of the folders
 * `ATLAS_ROUTE_BOOKS` names (parted by `:`), named by the start of their hash. `ATLAS_ROUTE_SHARD=<k>/<n>` takes
 * every n-th book from the k-th. Skipped where no folder holds a book.
 */

const FOLDERS = [path.join(corpusDir(), 'text-lab/unknown/pdfs'), ...(process.env.ATLAS_ROUTE_BOOKS ?? '').split(':').filter(Boolean)];
const [shard = 0, shards = 1] = (process.env.ATLAS_ROUTE_SHARD ?? '0/1').split('/').map(Number);

const files = FOLDERS.filter((folder) => existsSync(folder))
  .flatMap((folder) => readdirSync(folder).filter((file) => file.toLowerCase().endsWith('.pdf')).map((file) => path.join(folder, file)))
  .filter((_, at) => at % shards === shard);

describe.skipIf(files.length === 0)('a book with text', () => {
  it.each(files.map((file, at) => [at + 1, file] as const))('never ends at the scan reader: book %i', async (_at, file) => {
    const { pages, info } = await textPages(new Uint8Array(readFileSync(file)));
    const route = readingRoute(info);
    if (route.kind !== 'text') return;
    const asked: ScanAsked = { reads: [], boxes: [] };
    const text = createTextReader({ templates: () => Promise.resolve(templatesFrom([])), profiles: () => Promise.resolve(BUILT_IN_PROFILES) });
    const document = { info } as Parameters<typeof ownReadingOf>[0]['document'];
    const own = ownReadingOf({ pdf: draftPdfOf(info, 'Book.pdf', { kind: 'file', name: 'Book.pdf' }), unnamed: 'Book', document, reading: { schema: null } as Parameters<typeof ownReadingOf>[0]['reading'] }, initialExtractionState('Book.pdf', 'Book'));
    const outcome = await routedReader('text', { scan: scanStandIn(asked), text }).read(pages, new AbortController().signal, { onPage: () => undefined, onFound: () => undefined }, null, null, own);
    expect([outcome.reader.reader, asked.reads, outcome.complete], info.sha256.slice(0, 8)).toEqual(['text', [], true]);
  }, 600_000);
});
