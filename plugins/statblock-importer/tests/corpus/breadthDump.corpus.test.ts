import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PageContent } from '../../src/source/pdfTypes';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import { layOutTextBook, type TextPages } from '../../src/textReader/readTextBook';

/**
 * Keeps what the schema reader is measured on for books with a template-free truth (`ATLAS_BREADTH`, the folder with
 * `truth/` and `pdfs/`; `ATLAS_BREADTH_BOOKS`, their names; `ATLAS_BREADTH_CACHE`, where to): the laid-out lines of the
 * truth's pages and the pages' own words. Outside the repository: it is book text.
 */
const FOLDER = process.env.ATLAS_BREADTH ?? '';
const CACHE = process.env.ATLAS_BREADTH_CACHE ?? '';
const names = (process.env.ATLAS_BREADTH_BOOKS ?? '').split(',').filter(Boolean);

function wordsOf(content: PageContent) {
  return { spans: content.spans.map((span, at) => {
    const end = content.spans[at + 1]?.charStart ?? content.quads.length / 8;
    const xs = Array.from({ length: Math.max(0, end - span.charStart) }, (_, glyph) => {
      const all = [0, 2, 4, 6].map((corner) => content.quads[(span.charStart + glyph) * 8 + corner] ?? 0);
      return [Math.round(Math.min(...all) * 10) / 10, Math.round(Math.max(...all) * 10) / 10];
    });
    return { text: span.text, bbox: span.bbox, size: span.size, invisible: span.invisible, xs };
  }) };
}

describe.skipIf(!FOLDER || !CACHE || names.length === 0)('breadth cache', () => {
  it.each(names)('%s', async (name) => {
    const file = path.join(CACHE, `${name}.json`);
    if (existsSync(file)) return;
    const truth = JSON.parse(readFileSync(path.join(FOLDER, 'truth', `${name}.json`), 'utf8')) as { pageBase: number; statblocks: { frames: { page: number }[]; extras?: { page: number }[] }[] };
    const bytes = new Uint8Array(readFileSync(path.join(FOLDER, 'pdfs', `${name}.pdf`)));
    const { mupdf } = await loadMupdf();
    const opened = openMupdf(mupdf, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
    if (opened.kind !== 'opened') throw new Error('not opened');
    const { source } = opened;
    const text: TextPages = {
      count: source.info().pageCount,
      read: (page, use) => {
        try {
          return use(source.page(page));
        } catch {
          return null;
        }
      },
    };
    const { lines, glyphs } = await layOutTextBook(text, { profiles: BUILT_IN_PROFILES, skip: [], ocr: null }, () => Promise.resolve());
    const pages = [...new Set(truth.statblocks.flatMap((each) => [...each.frames, ...(each.extras ?? [])].map((part) => part.page - truth.pageBase)))];
    const letters = Object.fromEntries(pages.map((page) => [page, glyphs(page)?.spans.map((span) => span.glyphs?.map((glyph) => [glyph.text, Math.round(glyph.box[0] * 10) / 10, Math.round(glyph.box[2] * 10) / 10]) ?? null) ?? null]));
    const raw = Object.fromEntries(pages.map((page) => [page, text.read(page, wordsOf) ?? { spans: [] }]));
    source.close();
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, JSON.stringify({ lines: lines.filter((line) => pages.includes(line.page)), glyphs: letters, raw }));
    expect(pages.length).toBeGreaterThan(0);
  }, 600_000);
});
