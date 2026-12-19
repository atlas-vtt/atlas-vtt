import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analysePage } from '../../src/pipeline/analysePage';
import { bookSuspects, buildBookContext, NO_RULES } from '../../src/pipeline/bookContext';
import { summarisePage, type PageSummary } from '../../src/pipeline/summarise';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';

/**
 * Real books, from a local corpus only: `ATLAS_PDF_CORPUS=/path` with a `corpus.json` listing
 * `{ name, file, glyphs? }` (glyphs: private-use code point → its text, where known). Nothing of a
 * book is ever committed; without the variable these tests are skipped. They print what the
 * pipeline found per book.
 */

interface CorpusBook {
  readonly name: string;
  readonly file: string;
  readonly glyphs?: Readonly<Record<string, string>>;
}

const corpusDir = process.env.ATLAS_PDF_CORPUS ?? '';
const listing = corpusDir ? path.join(corpusDir, 'corpus.json') : '';
const books: readonly CorpusBook[] = listing && existsSync(listing) ? (JSON.parse(readFileSync(listing, 'utf8')) as { books: CorpusBook[] }).books : [];

describe.skipIf(books.length === 0)('the local PDF corpus', () => {
  for (const book of books) {
    it(book.name, async () => {
      const { mupdf } = await loadMupdf();
      const bytes = new Uint8Array(readFileSync(book.file));
      let started = performance.now();
      const outcome = openMupdf(mupdf, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
      expect(outcome.kind).toBe('opened');
      if (outcome.kind !== 'opened') return;
      const { source } = outcome;
      try {
        const info = source.info();
        const openMs = performance.now() - started;
        started = performance.now();
        const summaries: PageSummary[] = [];
        for (let page = 0; page < info.pageCount; page++) summaries.push(summarisePage(source.page(page)));
        const readMs = performance.now() - started;
        started = performance.now();
        const context = buildBookContext(summaries, NO_RULES);
        const contextMs = performance.now() - started;
        started = performance.now();
        let regions = 0;
        let containers = 0;
        let noise = 0;
        let unsure = 0;
        for (let page = 0; page < info.pageCount; page++) {
          const analysis = analysePage(source.page(page), context);
          regions += analysis.regions.length;
          containers += analysis.containers.length;
          noise += analysis.spans.filter((span) => span.noise === 'repeating').length;
          unsure += analysis.lines.filter((line) => line.endHyphen === 'unsure').length;
        }
        const analyseMs = performance.now() - started;
        const suspects = bookSuspects(summaries);
        const truth = book.glyphs ?? {};
        const truthCodes = suspects.filter((suspect) => suspect.space === 'unicode' && String(suspect.code) in truth);
        console.log(JSON.stringify({
          book: book.name, mb: +(bytes.byteLength / 1e6).toFixed(1), pages: info.pageCount, coverage: info.textCoverage.kind, mayExtract: info.mayExtract,
          ms: { open: Math.round(openMs), read: Math.round(readMs), context: Math.round(contextMs), analyse: Math.round(analyseMs) },
          regions, containers, repeatingSpans: noise, repeatingRules: context.repeating.length, captionFonts: context.captionFonts, unsureHyphens: unsure,
          hyphenRules: Object.keys(context.hyphens).length,
          glyphs: { suspects: suspects.length, suspectKeys: truthCodes.length },
        }));
      } finally {
        source.close();
      }
    }, 600_000);
  }
});
