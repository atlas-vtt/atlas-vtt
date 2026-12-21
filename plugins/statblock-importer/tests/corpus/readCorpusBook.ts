import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { BookPage } from '../../src/detect/detectTypes';
import { artBoxesOf } from '../../src/detect/bookPages';
import type { GlyphRemap } from '../../src/pipeline/analysisTypes';
import { analysePage } from '../../src/pipeline/analysePage';
import { bookSuspects, buildBookContext } from '../../src/pipeline/bookContext';
import { summarisePage, type PageSummary } from '../../src/pipeline/summarise';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import type { HarnessBook } from './corpusBooks';

/**
 * Reads a corpus book through the M2 pipeline with MuPDF in Node, as the worker does, and keeps the
 * result in the system's temporary folder (never in the repository), so rule changes downstream
 * run in seconds.
 */

const CACHE = path.join(tmpdir(), 'asi-corpus-cache');
/** Names the cached page analyses: raise it when a change to reading, normalisation or layout changes what a page gives. */
const PIPELINE_VERSION = 12;

/** Digits set at an offset in the private-use area, as the GM confirms them (spikes-reading §5): U+E53F → 0, U+E540 + n → n. */
export function confirmedGlyphs(harness: HarnessBook | null, summaries: readonly PageSummary[]): GlyphRemap[] {
  if (harness?.glyphs !== 'offset-digits') return [];
  return bookSuspects(summaries).flatMap((suspect): GlyphRemap[] => {
    if (suspect.space !== 'unicode') return [];
    if (suspect.code === 0xe53f) return [{ font: suspect.font, space: 'unicode', code: suspect.code, text: '0' }];
    if (suspect.code >= 0xe540 && suspect.code <= 0xe549) return [{ font: suspect.font, space: 'unicode', code: suspect.code, text: String(suspect.code - 0xe540) }];
    return [];
  });
}

export async function readCorpusBook(file: string, harness: HarnessBook | null): Promise<BookPage[]> {
  return (await readCorpusBookWith(file, harness?.glyphs ?? 'none', (summaries) => confirmedGlyphs(harness, summaries))).pages;
}

/** The pages and the glyph rules they were laid out with. */
export interface CorpusRead {
  readonly pages: BookPage[];
  readonly glyphs: GlyphRemap[];
}

/**
 * A corpus book read with the glyph rules `rulesFor` gives from the pages' summaries (the harness's
 * confirmed digits, or a profile's remaps); `tag` names those rules in the cache.
 */
export async function readCorpusBookWith(file: string, tag: string, rulesFor: (summaries: readonly PageSummary[]) => GlyphRemap[]): Promise<CorpusRead> {
  const bytes = new Uint8Array(readFileSync(file));
  const sha = createHash('sha256').update(bytes).digest('hex');
  const cached = path.join(CACHE, `${sha.slice(0, 16)}-v${PIPELINE_VERSION}-${tag}.json`);
  const cachedGlyphs = `${cached.slice(0, -'.json'.length)}.glyphs.json`;
  if (existsSync(cached) && existsSync(cachedGlyphs)) {
    return { pages: JSON.parse(readFileSync(cached, 'utf8')) as BookPage[], glyphs: JSON.parse(readFileSync(cachedGlyphs, 'utf8')) as GlyphRemap[] };
  }
  const { mupdf } = await loadMupdf();
  const outcome = openMupdf(mupdf, { bytes, sha256: sha });
  if (outcome.kind !== 'opened') throw new Error(`${file} did not open: ${outcome.kind}`);
  const { source } = outcome;
  try {
    const count = source.info().pageCount;
    const summaries = Array.from({ length: count }, (_, page) => summarisePage(source.page(page)));
    const glyphs = rulesFor(summaries);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(cachedGlyphs, JSON.stringify(glyphs));
    if (existsSync(cached)) return { pages: JSON.parse(readFileSync(cached, 'utf8')) as BookPage[], glyphs };
    const context = buildBookContext(summaries, { glyphs, hyphens: [] });
    const pages = Array.from({ length: count }, (_, page): BookPage => {
      const content = source.page(page);
      return { analysis: analysePage(content, context), art: artBoxesOf(content) };
    });
    writeFileSync(cached, JSON.stringify(pages));
    return { pages, glyphs };
  } finally {
    source.close();
  }
}
