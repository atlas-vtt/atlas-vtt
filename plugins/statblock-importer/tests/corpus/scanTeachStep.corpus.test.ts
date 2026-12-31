import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { NO_TEACHING, withFrame, withFix, type BookTeaching } from '../../src/teach/bookTeaching';
import { overScanned } from '../../src/teach/overScanned';
import { packOcrText } from '../../src/textReader/ocr/ocrText';
import { textSourceOf } from '../../src/textReader/ocr/textSource';
import type { OpenResult, TeachReply, WorkerRequest } from '../../src/worker/protocol';
import { WorkerHost } from '../../src/worker/workerHost';
import { corpusDir } from './corpusBooks';
import { readOcrText } from './ocrCache';
import { folderTemplates } from './textReading';
import { UNKNOWN_TEMPLATES, unknownBooks, wanted } from './unknownTruth';

/**
 * How long teaching a scanned book takes in the product's path, as the worker does it: the unknown suite's scanned books
 * with their kept recognition (`ocrCache`) handed in as the job hands it, laid out by the first step, then a box on a
 * statblock the user wants, a second box, and a value fixed on the statblock boxed first; then the last step laid over
 * a first reading as the job lays it (`overScanned`, timed apart; the step's own first reading stands in for the scan
 * reader's, of about its size). Prints the times; asserts that every step reads the book. Skipped without the books or
 * their recognition.
 */

const books = unknownBooks((process.env.ATLAS_UNKNOWN_BOOKS ?? '').split(',').filter(Boolean));
const templates = folderTemplates(path.join(corpusDir(), 'templates'), UNKNOWN_TEMPLATES).map((template) => ({ json: template.raw }));

async function timed<T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const started = performance.now();
  const value = await work();
  return { value, ms: performance.now() - started };
}

describe.skipIf(books.length === 0)('one step of teaching a scanned book through its recognised pages', () => {
  it.each(books.map((book) => [book.hash, book] as const))('%s', async (hash, truth) => {
    const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')) });
    const opened = (await host.handle({ method: 'open', file: new Blob([readFileSync(truth.pdf)]) })).result as OpenResult;
    if (opened.kind !== 'opened') throw new Error(`${hash} did not open.`);
    const kept = textSourceOf(opened.info) === 'ocr' ? readOcrText(opened.info.sha256) : null;
    if (!kept) return;
    const request = { profiles: BUILT_IN_PROFILES, templates, skip: [], ocr: packOcrText(kept) } satisfies Omit<Extract<WorkerRequest, { method: 'teach-text' }>, 'method' | 'teaching'>;
    const teach = (teaching: BookTeaching): Promise<{ value: TeachReply; ms: number }> => timed(async () => (await host.handle({ method: 'teach-text', teaching, ...request })).result as TeachReply);
    const laidOut = await teach(NO_TEACHING);
    const [first, second] = wanted(truth);
    if (!first || !second) return;
    const boxed = withFrame(NO_TEACHING, null, { parts: [first.parts[0] ?? { page: 0, rect: [0, 0, 1, 1] }] });
    const twice = withFrame(boxed, null, { parts: [second.parts[0] ?? { page: 0, rect: [0, 0, 1, 1] }] });
    const fixed = withFix(twice, { statblock: { parts: first.parts }, key: 'ac', value: { kind: 'typed', text: '19' } });
    const steps = [await teach(boxed), await teach(twice), await teach(fixed)];
    const scanned = laidOut.value.read.statblocks;
    const laid = await timed(() => Promise.resolve(overScanned(steps[2]?.value.read.statblocks ?? [], scanned, fixed.fixes ?? [])));
    console.log(`${hash}: ${opened.info.pageCount} pages; laid out with the first step ${laidOut.ms.toFixed(0)} ms (${scanned.length} statblocks); box ${steps.map((step) => step.ms.toFixed(0)).join(' ms, then ')} ms; laid over the reading ${laid.ms.toFixed(1)} ms`);
    expect(steps.every((step) => step.value.read.statblocks.length > 0)).toBe(true);
    await host.handle({ method: 'close' });
  }, 1_800_000);
});
