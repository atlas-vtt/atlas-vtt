import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { overlapArea, rectArea } from '../../src/geometry/rect';
import { overScanned } from '../../src/teach/overScanned';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import type { PdfDocInfo } from '../../src/source/pdfTypes';
import { textSourceOf } from '../../src/textReader/ocr/textSource';
import { corpusDir } from './corpusBooks';
import { NO_TEACHING, withFix } from '../../src/teach/bookTeaching';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import type { StepTeaching, TextTeaching } from '../../src/textReader/teach/teachBook';
import { CURVE } from './boxRun';
import { chooseFix, type FixMemory } from './unknownFixUser';
import { FIX_CURVE } from './unknownFixRun';
import { headlineOf } from './unknownReport';
import { unknownLearner } from './unknownLearners';
import { runUnknown, teachStep, unknownSetup, type UnknownSetup } from './unknownRun';
import { fieldShare, scoreRead, type ReadScore } from './unknownScore';
import { BOOKS, cachedBook, hasCaches } from './scanCorpus';
import { readCachedBook } from './scanReading';
import { unknownBooks, wanted } from './unknownTruth';
import { folderTemplates } from './textReading';
import { UNKNOWN_TEMPLATES } from './unknownTruth';

/**
 * What the first reading of a scanned book should be, measured against the unknown suite's outside
 * truth: the scan reader's outcome (its boxes recognised once, `scanCorpus`), our own recognition
 * read by the rules (`unknownRun`'s step 0), and the curves a user teaching the book sees after it
 * under suggest, boxes and then fixes (first wrong value): teaching through the recognition laid
 * over either first reading, the scan reader's values kept on the statblocks a step pairs with one
 * it read, and the product's way (`overScanned`) beside fixes kept to their statblock or spread over
 * every statblock. A scanned book of
 * the unknown suite is paired with the scan cache whose pages are its pages. Prints, asserts only
 * that every curve was measured. Skipped without both corpora.
 */

const books = unknownBooks((process.env.ATLAS_UNKNOWN_BOOKS ?? '').split(',').filter(Boolean));
const offered = folderTemplates(path.join(corpusDir(), 'templates'), UNKNOWN_TEMPLATES).map((template) => ({ json: template.raw }));

/** The scan cache whose pages have this PDF's count and sizes (the cache keeps a tenth of a point). */
function cacheOf(info: PdfDocInfo): string | null {
  return BOOKS.find((name) => {
    const { pages } = cachedBook(name);
    return pages.length === info.pageCount && pages.every((page, at) => Math.abs(page.w - (info.pages[at]?.width ?? 0)) < 0.5 && Math.abs(page.h - (info.pages[at]?.height ?? 0)) < 0.5);
  }) ?? null;
}

async function infoOf(pdf: string): Promise<PdfDocInfo> {
  const bytes = new Uint8Array(readFileSync(pdf));
  const { mupdf } = await loadMupdf();
  const opened = openMupdf(mupdf, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
  if (opened.kind !== 'opened') throw new Error(`${pdf} did not open`);
  try {
    return opened.source.info();
  } finally {
    opened.source.close();
  }
}

const pairs = (a: ReadStatblock, b: ReadStatblock): boolean => a.page === b.page && overlapArea(a.rect, b.rect) >= 0.5 * Math.min(rectArea(a.rect), rectArea(b.rect));

/** The step's statblocks with the scan reader's values where one it read stands on the same page over half of either. */
function keptScanValues(taught: readonly ReadStatblock[], scanned: readonly ReadStatblock[]): ReadStatblock[] {
  return taught.map((statblock) => {
    const twin = scanned.find((other) => pairs(other, statblock));
    return twin ? { ...statblock, fields: { ...statblock.fields, ...twin.fields }, doubts: twin.doubts } : statblock;
  });
}

/**
 * The fixes' own values on the statblocks fixed, as the book view sets them at once on a book the scan reader read
 * (`useFixActions`), taken here from the step's own reading of each fix.
 */
function withOwnValues(read: readonly ReadStatblock[], taught: readonly ReadStatblock[], fixes: readonly FieldFix[]): ReadStatblock[] {
  return read.map((statblock) => {
    const own = fixes.filter((fix) => fix.statblock.parts[0]?.page === statblock.page && overlapArea(fix.statblock.parts[0].rect, statblock.rect) >= 0.5 * rectArea(statblock.rect));
    const twin = taught.find((other) => pairs(other, statblock));
    if (!own.length || !twin) return statblock;
    const fields = { ...statblock.fields };
    for (const { key } of own) {
      if (twin.fields[key] === undefined) delete fields[key];
      else fields[key] = twin.fields[key];
    }
    return { ...statblock, fields };
  });
}

/** The product's way (`overScanned`) with every fixed value of a paired statblock taken from the step, or none but the statblock fixed. */
function spreadAll(taught: readonly ReadStatblock[], scanned: readonly ReadStatblock[], fixes: readonly FieldFix[]): ReadStatblock[] {
  const keys = [...new Set(fixes.map((fix) => fix.key))];
  return overScanned(taught, scanned.map((statblock) => ({ ...statblock, doubts: [...statblock.doubts, ...keys.map((key) => ({ kind: 'other' as const, detail: '', flag: key, paths: [key] }))] })), fixes);
}

/** Doubts are not scored, so the scan reader's taken away leave each fix on its own statblock. */
function hereOnly(taught: readonly ReadStatblock[], scanned: readonly ReadStatblock[], fixes: readonly FieldFix[]): ReadStatblock[] {
  return overScanned(taught, scanned.map((statblock) => ({ ...statblock, doubts: [] })), fixes);
}

/** The fix curve after the box curve, the user fixing what `shown` shows them. */
function fixCurve(setup: UnknownSetup, start: StepTeaching, shown: (taught: TextTeaching, fixes: readonly FieldFix[]) => readonly ReadStatblock[]): ReadScore[] {
  const memory: FixMemory = new Map();
  let teaching = { ...NO_TEACHING, boxes: start.boxes, answers: start.answers };
  let taught = teachStep(setup, teaching);
  let read = shown(taught, []);
  const steps = [scoreRead(read, setup.truth, 12)];
  for (let step = 1; step <= FIX_CURVE; step++) {
    const fix = chooseFix('first-wrong', { lines: setup.book.laidOut.lines, letters: (line) => setup.book.letters(line) }, read, setup.truth, memory, taught.values.check);
    if (!fix) break;
    teaching = withFix(teaching, fix);
    taught = teachStep(setup, teaching);
    read = shown(taught, teaching.fixes ?? []);
    steps.push(scoreRead(read, setup.truth, 12));
  }
  return steps;
}

const padded = (steps: readonly ReadScore[], length: number): ReadScore[] => [...steps, ...Array.from({ length: Math.max(0, length - steps.length) }, () => steps[steps.length - 1] as ReadScore)];

const percent = (score: ReadScore): string => (100 * fieldShare(score)).toFixed(1);

describe.skipIf(!hasCaches || books.length === 0)('the first reading of a scanned book', () => {
  it.each(books.map((book) => [book.hash, book] as const))('%s', async (hash, truth) => {
    const info = await infoOf(truth.pdf);
    const cache = textSourceOf(info) === 'ocr' ? cacheOf(info) : null;
    if (!cache) return;
    const setup = await unknownSetup(truth, offered, 12);
    const scanned = (await readCachedBook(cache)).statblocks;
    const run = runUnknown(setup, unknownLearner('learner', wanted(truth)), 'suggest', hash);
    const taught = run.teachings.map((teaching) => teachStep(setup, teaching).read.statblocks);
    const curves: Record<string, ReadScore[]> = {
      ocr: [...run.steps],
      scanThenOcr: [scoreRead(scanned, truth, 12), ...run.steps.slice(1)],
      scanKept: padded([scoreRead(scanned, truth, 12), ...taught.map((statblocks) => scoreRead(keptScanValues(statblocks, scanned), truth, 12))], 9),
      overScanned: padded([scoreRead(scanned, truth, 12), ...taught.map((statblocks) => scoreRead(overScanned(statblocks, scanned, []), truth, 12))], 9),
    };
    const start = run.teachings[Math.min(CURVE, run.teachings.length) - 1] ?? { boxes: [], answers: [] };
    const fixes = {
      fixOcr: fixCurve(setup, start, (step) => step.read.statblocks),
      fixHere: fixCurve(setup, start, (step, fixed) => withOwnValues(hereOnly(step.read.statblocks, scanned, fixed), step.read.statblocks, fixed)),
      fixSpread: fixCurve(setup, start, (step, fixed) => withOwnValues(spreadAll(step.read.statblocks, scanned, fixed), step.read.statblocks, fixed)),
      fixOverScanned: fixCurve(setup, start, (step, fixed) => withOwnValues(overScanned(step.read.statblocks, scanned, fixed), step.read.statblocks, fixed)),
    };
    for (const [name, steps] of Object.entries(fixes)) curves[name] = padded(steps, 9);
    const lines = Object.entries(curves).map(([name, steps]) => `${name.padEnd(12)} headline ${headlineOf(steps).toFixed(4)}  k: ${steps.slice(0, 9).map(percent).join(' ')}`);
    const added = taught.map((statblocks) => statblocks.filter((statblock) => !scanned.some((other) => pairs(other, statblock))).length);
    console.log(`${hash} (${cache}, ${scanned.length} statblocks read by the scan reader; taught statblocks over the whole book per step ${taught.map((statblocks) => statblocks.length).join(' ')}, of them pairing none read ${added.join(' ')})\n${lines.join('\n')}`);
    expect(Object.values(curves).every((steps) => steps.length > 0)).toBe(true);
  }, 1_800_000);
});
