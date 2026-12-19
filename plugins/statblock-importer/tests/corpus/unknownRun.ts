import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import type { BoxLearner, BoxLearning } from '../../src/textReader/teach/boxes/boxTypes';
import { readLayout, type LayoutRead, type TemplateInput } from '../../src/textReader/readLayout';
import { layOutTextBook, type TextBookReading, type TextPages } from '../../src/textReader/readTextBook';
import type { OpenResult, TeachReply } from '../../src/worker/protocol';
import { WorkerHost } from '../../src/worker/workerHost';
import { teachBook, type StepLearners, type StepTeaching, type TextTeaching } from '../../src/textReader/teach/teachBook';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import { contractErrors, CURVE, MAX_ACTIONS } from './boxRun';
import { act, ACTION_KINDS, seeded, type ActionKind, type Asked, type Policy, type Session } from './boxUser';
import { pairUp } from './unknownMatch';
import { scoreRead, type ReadScore } from './unknownScore';
import { onCovered, wanted, type UnknownBook } from './unknownTruth';
import { packOcrText, type OcrTextJson } from '../../src/textReader/ocr/ocrText';
import { textSourceOf } from '../../src/textReader/ocr/textSource';
import { readOcrText } from './ocrCache';

/**
 * A book no profile knows taught as a user teaches it, step by step, with every shipped profile in
 * play: laid out by its text as the worker lays it out, read at step 0 as the worker reads it (the
 * rules alone, or nothing where they read nothing and the book goes to the scan reader, which finds
 * nothing in a book with text), then after each user action read through `teachBook` with the
 * learner under test or one it is compared with. The simulated user (`boxUser`) boxes the required
 * parts of the statblocks they want and answers what is asked, judging candidates by this suite's
 * matching. The run goes past the learner's own stop so curves compare action for action. A
 * suggestion wholly off the pages a page-sampled truth covers cannot be judged, so the user passes
 * it over as if nothing were suggested and boxes the next statblock not found yet: an answer would
 * be a guess, and leaving it unanswered would have the same suggestion come back at every step.
 */

export interface UnknownSetup {
  readonly truth: UnknownBook;
  readonly book: TeachingBook;
  readonly pages: number;
  /** Step 0; null where the rules read no statblock, so the book goes to the scan reader. */
  readonly first: LayoutRead | null;
  readonly templates: readonly TemplateInput[];
  /** What one junk frame is charged, in values. */
  readonly meanValues: number;
  /** The pages our recogniser read, where the book's lines come from it (`textSource`), as kept by `ocrBooks.corpus.test.ts`. */
  readonly ocr: OcrTextJson | null;
}

export interface UnknownRun {
  /** The score at step 0 (no action) and after 1 … `MAX_ACTIONS` actions; once the user has nothing left to do, the last repeats. */
  readonly steps: readonly ReadScore[];
  readonly settledAt: number | null;
  /** Actions of each kind within the first `CURVE`. */
  readonly actions: Readonly<Record<ActionKind, number>>;
  /** The boxes and answers after each action, in order. */
  readonly teachings: readonly Pick<Session, 'boxes' | 'answers'>[];
  readonly errors: readonly string[];
}

export async function unknownSetup(truth: UnknownBook, templates: readonly TemplateInput[], meanValues: number): Promise<UnknownSetup> {
  const bytes = new Uint8Array(readFileSync(truth.pdf));
  const { mupdf } = await loadMupdf();
  const opened = openMupdf(mupdf, { bytes, sha256: createHash('sha256').update(bytes).digest('hex') });
  if (opened.kind !== 'opened') throw new Error(`${truth.hash} did not open: ${opened.kind}`);
  const { source } = opened;
  try {
    const pages = source.info().pageCount;
    const kept = textSourceOf(source.info()) === 'ocr' && process.env.ATLAS_UNKNOWN_OCR !== '0' ? readOcrText(source.info().sha256) : null;
    const ocr = kept && packOcrText(kept);
    const text: TextPages = {
      count: pages,
      read: (page, use) => {
        try {
          return use(source.page(page));
        } catch {
          return null;
        }
      },
    };
    const read = await layOutTextBook(text, { profiles: BUILT_IN_PROFILES, skip: [], ocr }, () => Promise.resolve());
    // The source closes below: the glyphs of the pages the truth's statblocks stand on, which drags are made on, are read now.
    const glyphs = new Map([...new Set(truth.statblocks.flatMap((statblock) => [...statblock.parts, ...statblock.extras].map((part) => part.page)))].map((page) => [page, read.glyphs(page)]));
    const laidOut = { ...read, glyphs: (page: number) => glyphs.get(page) ?? null };
    const book = new TeachingBook(laidOut);
    const first = readLayout(laidOut.lines, BUILT_IN_PROFILES, templates, { detection: laidOut.detection, facts: book.facts, reading: book.reading(templates) });
    return { truth, book, pages, first, templates, meanValues, ocr };
  } finally {
    source.close();
  }
}

function judgeable(truth: UnknownBook, learning: Asked | null): Asked | null {
  if (!learning?.next || onCovered(truth, learning.next.parts)) return learning;
  return { candidates: learning.candidates, next: null };
}

/** The step a teaching gives, as the worker's `teach-text` gives it. */
export function teachStep(setup: UnknownSetup, teaching: StepTeaching, learners: StepLearners = {}): TextTeaching {
  return teachBook(setup.book, { boxes: teaching.boxes, answers: teaching.answers, ...(teaching.fixes ? { fixes: teaching.fixes } : {}) }, BUILT_IN_PROFILES, setup.templates, learners);
}

export function runUnknown(setup: UnknownSetup, learner: BoxLearner, policy: Policy, seed: string): UnknownRun {
  const truths = wanted(setup.truth);
  const boxes = truths.map((truth) => ({ parts: truth.parts }));
  const session: Session = { boxes: [], answers: [], boxed: new Set() };
  const random = seeded(`${seed}:${policy}`);
  const steps: ReadScore[] = [scoreRead(setup.first?.statblocks ?? [], setup.truth, setup.meanValues)];
  const actions = Object.fromEntries(ACTION_KINDS.map((kind) => [kind, 0])) as Record<ActionKind, number>;
  const errors: string[] = [];
  const seen: { learnt: BoxLearning | null } = { learnt: null };
  const spy: BoxLearner = (book, drawn, answers) => {
    const learnt = learner(book, drawn, answers);
    seen.learnt = learnt;
    return learnt;
  };
  const teachings: Pick<Session, 'boxes' | 'answers'>[] = [];
  let taught: TextTeaching | null = null;
  let settledAt: number | null = null;
  for (let step = 1; step <= MAX_ACTIONS; step++) {
    const kind = act(policy, boxes, session, judgeable(setup.truth, taught?.learning ?? null), random, (candidates) => pairUp(candidates, truths));
    if (!kind) break;
    if (step <= CURVE) actions[kind]++;
    teachings.push({ boxes: [...session.boxes], answers: [...session.answers] });
    try {
      taught = teachStep(setup, session, { boxes: spy });
    } catch (error: unknown) {
      errors.push(`threw after ${step} actions: ${String(error)}`);
      break;
    }
    if (seen.learnt) errors.push(...contractErrors(setup, seen.learnt));
    steps.push(scoreRead(taught.read.statblocks, setup.truth, setup.meanValues));
    if (settledAt === null && taught.learning.settled) settledAt = step;
  }
  if (taught && JSON.stringify(teachStep(setup, session, { boxes: learner })) !== JSON.stringify(taught)) errors.push('the same boxes and answers read something else');
  const last = steps[steps.length - 1];
  while (last && steps.length <= MAX_ACTIONS) steps.push(last);
  return { steps, settledAt, actions, teachings, errors: [...new Set(errors)] };
}

/** The worker's own replies for the book: its first reading, then a `teach-text` for each teaching, in order, as the plugin asks for them. */
export async function workerReplies(setup: UnknownSetup, teachings: readonly StepTeaching[]): Promise<{ readonly first: LayoutRead | null; readonly steps: readonly TextTeaching[] }> {
  const host = new WorkerHost({ loadRuntime: loadMupdf, sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')) });
  const opened = (await host.handle({ method: 'open', file: new Blob([readFileSync(setup.truth.pdf)]) })).result as OpenResult;
  if (opened.kind !== 'opened') throw new Error(`${setup.truth.hash} did not open in the worker`);
  const request = { profiles: BUILT_IN_PROFILES, templates: setup.templates, skip: [], ocr: setup.ocr };
  const first = ((await host.handle({ method: 'read-text', ...request })).result as TextBookReading).read;
  const steps: TextTeaching[] = [];
  for (const teaching of teachings) {
    const { skipped: _skipped, ...reply } = (await host.handle({ method: 'teach-text', teaching: { version: 1, ...teaching }, ...request })).result as TeachReply;
    steps.push(reply);
  }
  await host.handle({ method: 'close' });
  return { first, steps };
}
