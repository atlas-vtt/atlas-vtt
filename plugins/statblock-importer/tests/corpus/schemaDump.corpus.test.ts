import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import type { PageContent } from '../../src/source/pdfTypes';
import { packOcrText } from '../../src/textReader/ocr/ocrText';
import { textSourceOf, withOcrText } from '../../src/textReader/ocr/textSource';
import { readLayout } from '../../src/textReader/readLayout';
import { layOutTextBook, type TextPages } from '../../src/textReader/readTextBook';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import { act, seeded, type Session } from './boxUser';
import { corpusDir } from './corpusBooks';
import { readOcrText } from './ocrCache';
import { folderTemplates } from './textReading';
import { unknownLearner } from './unknownLearners';
import { frameOf } from './unknownMatch';
import { withTruthRecords } from './unknownOracle';
import { teachStep, type UnknownSetup } from './unknownRun';
import { UNKNOWN_TEMPLATES, unknownBooks, wanted } from './unknownTruth';

/**
 * Keeps what the schema prototype is measured on, once per book, outside the repository
 * (`ATLAS_SCHEMA_CACHE`): the book's laid-out lines, the page's own text as MuPDF gives it on the
 * truth's pages, the frames the user sees after 0 to 3 boxes and after 8, and what today's engine reads into them.
 */
const CACHE = process.env.ATLAS_SCHEMA_CACHE ?? '';
const only = (process.env.ATLAS_UNKNOWN_BOOKS ?? '').split(',').filter(Boolean);
const books = CACHE ? unknownBooks(only) : [];
const STEPS = [1, 2, 3, 8];

const kept = (statblocks: readonly ReadStatblock[]) => statblocks.map((statblock) => ({ parts: frameOf(statblock).parts, fields: statblock.fields, doubts: statblock.doubts.flatMap((doubt) => doubt.paths), templateId: statblock.templateId ?? null, kind: statblock.kind ?? null }));

function rawOf(content: PageContent) {
  return {
    width: content.width,
    height: content.height,
    vectors: content.vectors.map((shape) => shape.bbox),
    spans: content.spans.map((span, at) => {
      const end = content.spans[at + 1]?.charStart ?? content.quads.length / 8;
      const xs = Array.from({ length: Math.max(0, end - span.charStart) }, (_, glyph) => {
        const q = (span.charStart + glyph) * 8;
        const all = [content.quads[q] ?? 0, content.quads[q + 2] ?? 0, content.quads[q + 4] ?? 0, content.quads[q + 6] ?? 0];
        return [Math.round(Math.min(...all) * 10) / 10, Math.round(Math.max(...all) * 10) / 10];
      });
      return { text: span.text, bbox: span.bbox, size: span.size, invisible: span.invisible, color: span.color, font: content.fonts[span.font]?.family ?? '', xs };
    }),
  };
}

describe.skipIf(books.length === 0)('schema cache', () => {
  it.each(books.map((book) => [book.hash, book] as const))('%s', async (hash, truth) => {
    const file = path.join(CACHE, `${hash}.json`);
    const readingsFile = path.join(CACHE, `${hash}.readings.json`);
    if (existsSync(file) && existsSync(readingsFile)) return;
    const templates = folderTemplates(path.join(corpusDir(), 'templates'), UNKNOWN_TEMPLATES).map((template) => ({ json: template.raw }));
    const bytes = new Uint8Array(readFileSync(truth.pdf));
    const { mupdf } = await loadMupdf();
    const opened = openMupdf(mupdf, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
    if (opened.kind !== 'opened') throw new Error('not opened');
    const { source } = opened;
    const recognised = textSourceOf(source.info()) === 'ocr' ? readOcrText(source.info().sha256) : null;
    const ocr = recognised && packOcrText(recognised);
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
    const laidOut = await layOutTextBook(text, { profiles: BUILT_IN_PROFILES, skip: [], ocr }, () => Promise.resolve());
    const book = new TeachingBook(laidOut);
    const first = readLayout(laidOut.lines, BUILT_IN_PROFILES, templates, { detection: laidOut.detection, facts: book.facts, reading: book.reading(templates) });
    const setup: UnknownSetup = { truth, book, pages: text.count, first, templates, meanValues: 12, ocr };
    const truths = wanted(truth);
    const boxes = truths.map((each) => ({ parts: each.parts }));
    const frames: Record<string, ReturnType<typeof kept>> = { 0: kept(first?.statblocks ?? []) };
    const learner = unknownLearner('learner', truths);
    for (const steps of truths.length ? STEPS : []) {
      const session: Session = { boxes: [], answers: [], boxed: new Set() };
      for (let step = 0; step < steps; step++) act('pick-book', boxes, session, null, seeded(hash));
      frames[steps] = kept(teachStep(setup, session, { boxes: learner }).read.statblocks);
    }
    const perfect = withTruthRecords(setup);
    if (truths.length) {
      // Today's own reading of each statblock before any template: its label pairs, entries, lines and text.
      const { reader, mapping } = perfect.book.reading(templates);
      writeFileSync(readingsFile, JSON.stringify(mapping.variants.flatMap((variant) => reader.readingsOf(variant)?.readings ?? [])));
    }
    if (existsSync(file)) return;
    const oracle = truths.length ? kept(teachStep(perfect, { boxes: boxes.slice(0, 1), answers: [] }, { boxes: unknownLearner('oracle', truths) }).read.statblocks) : [];
    const pages = new Set([...truth.statblocks.flatMap((each) => [...each.parts, ...each.extras]), ...Object.values(frames).flatMap((each) => each.flatMap((frame) => frame.parts))].map((part) => part.page));
    const truthPages = new Set(truth.statblocks.flatMap((each) => each.parts.map((part) => part.page)));
    const own = withOcrText(text, recognised);
    const raw = Object.fromEntries([...truthPages].map((page) => [page, own.read(page, rawOf)]));
    const glyphs = Object.fromEntries([...pages].map((page) => [page, laidOut.glyphs(page)?.spans.map((span) => span.glyphs?.map((glyph) => [glyph.text, Math.round(glyph.box[0] * 10) / 10, Math.round(glyph.box[2] * 10) / 10]) ?? null) ?? null]));
    source.close();
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, JSON.stringify({ hash, lines: laidOut.lines, labels: laidOut.detection.labels, frames, oracle, raw, glyphs }));
    expect(oracle.length).toBe(truths.length);
  }, 1_800_000);
});
