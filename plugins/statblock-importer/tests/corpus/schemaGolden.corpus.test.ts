import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import { layOutTextBook, type TextPages } from '../../src/textReader/readTextBook';
import { corpusBookOf, harnessBook, loadGolden } from './corpusBooks';
import { goldenBoxes } from './goldenBoxes';

/**
 * Keeps statblocks of the corpus's known books as the schema prototype reads them, framed by where their golden's
 * values stand: books of systems the prototype was never worked on, for a second first reading (`ATLAS_SCHEMA_PDF`,
 * one file, `ATLAS_SCHEMA_CACHE`). Up to `SAMPLE` statblocks, evenly spaced through the book.
 */
const CACHE = process.env.ATLAS_SCHEMA_CACHE ?? '';
const PDF = process.env.ATLAS_SCHEMA_PDF ?? '';
const SAMPLE = 30;

describe.skipIf(!CACHE || !PDF || !existsSync(PDF))('schema cache of a known book', () => {
  it('keeps it', async () => {
    const bytes = new Uint8Array(readFileSync(PDF));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const listed = corpusBookOf(sha256);
    const golden = listed && loadGolden(listed);
    if (!listed || !golden) throw new Error('no golden');
    const { mupdf } = await loadMupdf();
    const opened = openMupdf(mupdf, { bytes, sha256 });
    if (opened.kind !== 'opened') throw new Error('not opened');
    const { source } = opened;
    const text: TextPages = { count: source.info().pageCount, read: (page, use) => use(source.page(page)) };
    const { lines, glyphs } = await layOutTextBook(text, { profiles: BUILT_IN_PROFILES, skip: [], ocr: null }, () => Promise.resolve());
    const boxes = goldenBoxes(lines, golden.statblocks).filter((each) => !each.unnamed);
    const step = Math.max(1, boxes.length / SAMPLE);
    const chosen = Array.from({ length: Math.min(SAMPLE, boxes.length) }, (_, at) => boxes[Math.floor(at * step)]).flatMap((box) => box ?? []);
    const templates = harnessBook(listed.id)?.templates ?? {};
    const truths = chosen.map((box, at) => {
      const { image: _image, name: _name, ...fields } = box.golden.fields;
      return { id: `g${at}`, names: [box.golden.name], parts: box.statblock.parts, extras: [], optional: null, fields: Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== '' && !(Array.isArray(value) && value.length === 0))), anyOf: {}, unscored: false };
    });
    const pages = [...new Set(truths.flatMap((truth) => truth.parts.map((part) => part.page)))];
    const kept = Object.fromEntries(pages.map((page) => [page, glyphs(page)?.spans.map((span) => span.glyphs?.map((glyph) => [glyph.text, Math.round(glyph.box[0] * 10) / 10, Math.round(glyph.box[2] * 10) / 10]) ?? null) ?? null]));
    const own = new Set(pages);
    writeFileSync(path.join(CACHE, `${listed.id}.json`), JSON.stringify({ hash: listed.id, lines: lines.filter((line) => own.has(line.page)), frames: {}, oracle: [], raw: {}, glyphs: kept, truth: { template: templates[chosen[0]?.golden.variant ?? ''] ?? '', statblocks: truths } }));
    source.close();
    expect(truths.length).toBeGreaterThan(0);
  }, 600_000);
});
