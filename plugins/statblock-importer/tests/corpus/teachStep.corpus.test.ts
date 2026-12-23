import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { NO_TEACHING, withAnswer, withBox, withFix, type BookTeaching } from '../../src/teach/bookTeaching';
import type { Rect } from '../../src/geometry/rect';
import type { LayerLine } from '../../src/scan/scanTypes';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { DraggedWord, FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import { pageWords, pointedWords } from '../../src/ui/scan/book/pointWords';
import type { TextBookReading } from '../../src/textReader/readTextBook';
import type { OpenResult, TeachReply, WorkerRequest } from '../../src/worker/protocol';
import { WorkerHost } from '../../src/worker/workerHost';
import { corpusBooks, corpusDir } from './corpusBooks';
import { folderTemplates } from './textReading';
import { frameOf } from './unknownMatch';

/**
 * How long one step of teaching takes once a Book was read by its text, as the worker does it: the
 * PDFs of `ATLAS_TEXT_PDFS`, else the books of the corpus listing found on this machine, read once,
 * then taught a box on their first statblock, a yes and a no to what is asked, and after the box two
 * fixes of a statblock found: its first value read shown where it was read, and its second emptied;
 * then, where the book gives that many, `MANY_FIXES` fixes one after the other, each value read shown
 * where it was read, each on the next statblock and on another of its fields than the fix before
 * (`rotated`): every fix that binds a rule makes a new state of its kind and of every kind read into
 * the same template, and a step reads every fix's kind again as it stood before that fix.
 * Each step must stay under `STEP_MS`, the time a user waits after a box, an answer or a fix, and the
 * yes must find at least the statblocks the box found: it confirms one more, and takes none away.
 * Named by the start of the hash.
 */

const STEP_MS = 1000;
const MANY_FIXES = 41;
const PDFS = process.env.ATLAS_TEXT_PDFS ?? '';
const files: readonly string[] = PDFS ? readdirSync(PDFS).filter((file) => file.toLowerCase().endsWith('.pdf')).map((file) => path.join(PDFS, file)) : corpusBooks().map((book) => book.path);
const templates = folderTemplates(path.join(corpusDir(), 'templates')).map((template) => ({ json: template.raw }));

/** The words Extract's screen takes for a drag over each of `rects` on a page, from the page's text layer. */
type Dragged = (page: number, rects: readonly Rect[]) => Promise<DraggedWord[]>;

/** One fix per statblock, statblock after statblock, the `n`th on its `n`th field read (counting round): the fields rotate as the statblocks do. */
async function rotated(statblocks: readonly ReadStatblock[], dragged: Dragged): Promise<FieldFix[]> {
  const fixes = await Promise.all(statblocks.map(async (each, at): Promise<FieldFix[]> => {
    const shown = Object.entries(each.regions ?? {}).filter(([key]) => key !== 'name');
    const [key, rects] = shown[at % Math.max(1, shown.length)] ?? [];
    const words = key && rects ? await dragged(each.page, rects) : [];
    return key && words.length > 0 ? [{ statblock: frameOf(each), key, value: { kind: 'region', words } }] : [];
  }));
  return fixes.flat();
}

async function timed<T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const started = performance.now();
  const value = await work();
  return { value, ms: performance.now() - started };
}

describe.skipIf(files.length === 0)('one step of teaching a book read by its text', () => {
  it.each(files.map((file, at) => [at + 1, file] as const))('book %i', async (_at, file) => {
    const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')) });
    const opened = (await host.handle({ method: 'open', file: new Blob([readFileSync(file)]) })).result as OpenResult;
    if (opened.kind !== 'opened') throw new Error(`${file} did not open.`);
    const request = { profiles: BUILT_IN_PROFILES, templates, skip: [] } satisfies Omit<Extract<WorkerRequest, { method: 'read-text' }>, 'method'>;
    const reading = await timed(async () => (await host.handle({ method: 'read-text', ...request })).result as TextBookReading);
    const first = reading.value.read?.statblocks[0];
    const book = opened.info.sha256.slice(0, 8);
    if (!first) {
      console.log(`${book}: ${opened.info.pageCount} pages read in ${reading.ms.toFixed(0)} ms, no statblock to box`);
      return;
    }
    const dragged: Dragged = async (page, rects) => {
      const words = pageWords((await host.handle({ method: 'scan-layer', page })).result as LayerLine[]);
      return rects.flatMap((rect) => pointedWords(words, page, rect).words);
    };
    const teach = (teaching: BookTeaching): Promise<{ value: TeachReply; ms: number }> => timed(async () => (await host.handle({ method: 'teach-text', teaching, ...request })).result as TeachReply);
    const boxed = withBox(NO_TEACHING, { page: first.page, rect: first.rect }).teaching;
    const steps = [await teach(boxed)];
    const asked = steps[0]?.value.learning.next;
    if (asked) steps.push(await teach(withAnswer(boxed, { candidate: asked, verdict: 'yes' }).teaching));
    if (asked) steps.push(await teach(withAnswer(boxed, { candidate: asked, verdict: 'no' }).teaching));
    const shown = steps[0]?.value.read.statblocks.find((statblock) => Object.keys(statblock.regions ?? {}).filter((key) => key !== 'name').length >= 2);
    const [placed, emptied] = Object.entries(shown?.regions ?? {}).filter(([key]) => key !== 'name');
    if (shown && placed && emptied) {
      const statblock = frameOf(shown);
      const pointed = withFix(boxed, { statblock, key: placed[0], value: { kind: 'region', words: await dragged(shown.page, placed[1]) } });
      steps.push(await teach(pointed), await teach(withFix(pointed, { statblock, key: emptied[0], value: { kind: 'none' } })));
    }
    const shownWhere = await rotated(steps[0]?.value.read.statblocks ?? [], dragged);
    let fixed = boxed;
    for (const fix of shownWhere.length >= MANY_FIXES ? shownWhere.slice(0, MANY_FIXES) : []) {
      fixed = withFix(fixed, fix);
      steps.push(await teach(fixed));
    }
    console.log(`${book}: ${opened.info.pageCount} pages read in ${reading.ms.toFixed(0)} ms; teach steps ${steps.map((step) => `${step.ms.toFixed(0)} ms (${step.value.read.statblocks.length} found)`).join(', ')}`);
    for (const step of steps) expect(step.ms).toBeLessThan(STEP_MS);
    const [box, yes] = steps;
    if (box && yes) expect(yes.value.read.statblocks.length).toBeGreaterThanOrEqual(box.value.read.statblocks.length);
  }, 600_000);
});
