import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { routedReader } from '../../src/scanJob/reading/readingRoute';
import { createTextReader } from '../../src/scanJob/text/textReader';
import { scanStandIn, textPages, type ScanAsked } from '../scanJob/textBooks';
import { corpusBookOf, corpusBooks, corpusDir, harnessBook, loadGolden } from './corpusBooks';
import { doubtSummary, placedValues } from './scanReading';
import { folderTemplates, movedAnchors, scoreText, templateCounts, textReached } from './textReading';

/**
 * The books with a text layer, read on the route the plugin gives them, as a job drives it: the
 * PDFs of `ATLAS_TEXT_PDFS`, else the books of the corpus listing found on this machine, with the
 * built-in templates and the vault templates of `ATLAS_TEXT_TEMPLATES` (the corpus's `templates/`
 * unless named). A book no layout fits goes to the scan reader, which stands in here and only
 * notes that it was asked; the outcome's stamp says which reader read the book. Each book is held to what it reached (`textReading.ts`) and named by the
 * start of its hash, never by its title. Skipped where neither folder holds a book.
 */

const PDFS = process.env.ATLAS_TEXT_PDFS ?? '';
const TEMPLATES = process.env.ATLAS_TEXT_TEMPLATES ?? path.join(corpusDir(), 'templates');

const files: readonly string[] = PDFS
  ? readdirSync(PDFS).filter((file) => file.toLowerCase().endsWith('.pdf')).map((file) => path.join(PDFS, file))
  : corpusBooks().map((book) => book.path);

describe.skipIf(files.length === 0)('books with a text layer, read by the text reader', () => {
  it.each(files.map((file, at) => [at + 1, file] as const))('book %i', async (_at, file) => {
    const { pages, info } = await textPages(new Uint8Array(readFileSync(file)));
    const book = info.sha256.slice(0, 8);
    const asked: ScanAsked = { reads: [], boxes: [] };
    const offered = folderTemplates(TEMPLATES);
    const text = createTextReader({ templates: () => Promise.resolve(offered), profiles: () => Promise.resolve(BUILT_IN_PROFILES) });
    const reader = routedReader('text', { scan: scanStandIn(asked), text });
    const started = performance.now();
    const { statblocks, complete, reader: stamp } = await reader.read(pages, new AbortController().signal, { onPage: () => undefined, onFound: () => undefined }, null, null);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const readBy = stamp.reader;
    expect(readBy === 'scan').toBe(asked.reads.length > 0);
    const { clear, families } = doubtSummary(statblocks);
    const { placed, values } = placedValues(statblocks);
    const doubts = statblocks.flatMap((statblock) => statblock.doubts);
    const templates = templateCounts(statblocks);
    const corpusBook = corpusBookOf(info.sha256);
    const golden = corpusBook ? loadGolden(corpusBook) : null;
    const harness = corpusBook ? harnessBook(corpusBook.id) : null;
    const score = golden && harness ? scoreText(statblocks, golden, harness) : null;
    console.log([
      `${book}: ${info.pageCount} pages, read by the ${readBy} reader in ${seconds} s: ${statblocks.length} statblocks, ${clear} without a doubt`,
      `  statblocks per doubt family: ${JSON.stringify(families)}; ${doubts.filter((doubt) => doubt.paths.length > 0).length}/${doubts.length} doubts on a value; ${placed}/${values} values placed on the page`,
      `  statblocks per template: ${JSON.stringify(templates)}`,
      score ? `  truth: matched ${score.matched}/${score.truths}; fields ${score.right}/${score.fields} = ${((100 * score.right) / Math.max(1, score.fields)).toFixed(2)}%; wrong per key ${JSON.stringify(score.wrong)}; ${score.unseen.length} read wrong in statblocks without a doubt` : '  no truth',
    ].join('\n'));
    expect(complete).toBe(true);
    const bar = textReached(book);
    expect(bar, `${book}: text-lab/reached.json names no numbers for it`).toBeDefined();
    if (!bar) return;
    expect(readBy).toBe(bar.reader);
    expect(statblocks.length).toBeGreaterThanOrEqual(bar.read);
    expect(clear).toBeGreaterThanOrEqual(bar.unflagged);
    expect(placed / Math.max(1, values)).toBeGreaterThanOrEqual(bar.placed ?? 0);
    expect(templates).toEqual(bar.templates);
    if (bar.truth) {
      expect(score?.matched ?? 0).toBeGreaterThanOrEqual(bar.truth.matched);
      expect((score?.right ?? 0) / Math.max(1, score?.fields ?? 0)).toBeGreaterThanOrEqual(bar.truth.fieldShare);
      expect(score?.unseen.length ?? 0, JSON.stringify(score?.unseen)).toBeLessThanOrEqual(bar.truth.unseen);
    }
    expect(movedAnchors(statblocks, bar.anchors)).toEqual([]);
  }, 3_600_000);
});
