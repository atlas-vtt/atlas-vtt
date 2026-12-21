import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { knownProfile } from '../../src/textReader/readLayout';
import { CURVE } from './boxRun';
import { POLICIES, type Policy } from './boxUser';
import { corpusDir } from './corpusBooks';
import { folderTemplates } from './textReading';
import { UNKNOWN_LEARNERS, unknownLearner, type UnknownLearnerName } from './unknownLearners';
import { headlineOf, pooledSteps, unknownReport, type UnknownBookRun, type UnknownPlan } from './unknownReport';
import { FIX_PLAN, FIX_PLAN_QUICK, fixHeadlineOf, pooledFixSteps, type FixRuns } from './unknownFixReport';
import { FIX_CURVE, runFixes } from './unknownFixRun';
import { fixLearnerUnderTest } from './unknownLearners';
import { runUnknown, teachStep, unknownSetup, workerReplies, type UnknownRun } from './unknownRun';
import { truthReading, withTruthRecords } from './unknownOracle';
import { emptyReadScore, fieldShare, scoreRead } from './unknownScore';
import { UNKNOWN_DIR, UNKNOWN_TEMPLATES, unknownBooks, wanted } from './unknownTruth';

/**
 * Whether teaching by boxes works on books no shipped profile knows, judged by a truth made outside
 * our reader (`unknownTruth`). Each book of `text-lab/unknown/` whose PDF is on this machine is read
 * with every shipped profile in play and taught step by step (`unknownRun`) under three policies, by
 * the learner under test between an oracle and a broken learner; what the user sees at each step is
 * scored (`unknownScore`). Each book is held to what the learner under test reached under suggest
 * (`text-lab/unknown/reached.json`, by the start of its hash); a book without bars is reported, not
 * failed. Besides the corpus templates the books are offered the user templates of
 * `text-lab/unknown/templates/`. `ATLAS_UNKNOWN_BOOKS=<hash,…>` runs some books,
 * `ATLAS_UNKNOWN_QUICK=1` only the learner under test under suggest, `ATLAS_UNKNOWN_REPORT=<file>`
 * writes the printout, `ATLAS_UNKNOWN_WRITE_BARS=1` writes this run's numbers as the bars (from a
 * full run only), `ATLAS_UNKNOWN_TEMPLATE=truth` offers each book only its truth's template. Skipped
 * where no such PDF is on the machine.
 */

/** The learner under test, policy suggest. */
interface UnknownReached {
  /** The headline: values right of all statblocks wanted, junk charged, mean over steps 0 … `CURVE`. */
  readonly headline: number;
  /** After `CURVE` actions: statblocks found, framed whole, named right; values right; frames that are statblocks. */
  readonly recall8: number;
  readonly whole8: number;
  readonly names8: number;
  readonly fields8: number;
  readonly precision8: number;
  /** At most: the share of found statblocks' values wrong without a doubt, and junk frames before any box. */
  readonly wrongNoDoubtShare8: number;
  readonly junk0: number;
}

const REACHED_FILE = path.join(UNKNOWN_DIR, 'reached.json');
const reached = (existsSync(REACHED_FILE) ? JSON.parse(readFileSync(REACHED_FILE, 'utf8')) : {}) as Record<string, UnknownReached>;
const only = (process.env.ATLAS_UNKNOWN_BOOKS ?? '').split(',').filter(Boolean);
const QUICK = process.env.ATLAS_UNKNOWN_QUICK === '1';
const WRITE_BARS = process.env.ATLAS_UNKNOWN_WRITE_BARS === '1';
if (QUICK && WRITE_BARS) throw new Error('ATLAS_UNKNOWN_WRITE_BARS writes bars from a full run only; unset ATLAS_UNKNOWN_QUICK');
const plan: UnknownPlan = QUICK ? { learners: ['learner'], policies: ['suggest'], fixes: FIX_PLAN_QUICK } : { learners: UNKNOWN_LEARNERS, policies: POLICIES, fixes: FIX_PLAN };
const books = unknownBooks(only);
const offered = folderTemplates(path.join(corpusDir(), 'templates'), UNKNOWN_TEMPLATES);
/** Each book offered only the template its truth is keyed for, as when the user picks it: measures what the pick is worth. */
const TRUTH_TEMPLATE = process.env.ATLAS_UNKNOWN_TEMPLATE === 'truth';
if (TRUTH_TEMPLATE && WRITE_BARS) throw new Error('ATLAS_UNKNOWN_WRITE_BARS writes bars from the template the reader chooses itself; unset ATLAS_UNKNOWN_TEMPLATE');
const templatesFor = (truth: { readonly template: string }): { readonly json: unknown }[] => {
  const chosen = TRUTH_TEMPLATE ? offered.filter((template) => template.id === truth.template) : [];
  return (chosen.length ? chosen : offered).map((template) => ({ json: template.raw }));
};
/** What one junk frame is charged, in values: fixed, so adding a book to the suite moves no other book's numbers. */
const meanValues = 12;
/** What a user waits at most after a fix, as after a box or an answer (`teachStep.corpus.test.ts`). */
const FIX_STEP_MS = 1000;
/**
 * How many more wrong values the learner under test may bring than the baseline that sets each fix's own value alone,
 * over the whole suite after the fix curve (`ReadScore.carriedWrong`). The baseline counts the values the simulated
 * user set wrong itself; the learner also carries values to statblocks nobody fixed, and the two meet different
 * values to fix, so they cannot be held equal. Measured 2026-12-07: the learner brought 14 wrong values against the
 * baseline's 4 while it brought about 140 more right ones; the slack keeps that rate with two values of room, so a
 * change that carries wrong values to more than a couple of statblocks fails.
 */
const CARRIED_WRONG_SLACK = 12;
const floor = (value: number): number => Math.floor(value * 10_000) / 10_000;
const share = (part: number, whole: number): number => (whole ? part / whole : 1);

function reachedOf(run: UnknownRun): UnknownReached {
  const last = run.steps[CURVE] ?? emptyReadScore();
  const first = run.steps[0] ?? emptyReadScore();
  return {
    headline: floor(headlineOf(run.steps)),
    recall8: floor(share(last.found, last.truths)),
    whole8: floor(share(last.whole, last.truths)),
    names8: floor(share(last.names, last.truths)),
    fields8: floor(fieldShare(last)),
    precision8: floor(share(last.found, last.found + last.junk)),
    wrongNoDoubtShare8: Math.ceil(share(last.wrongNoDoubt, last.foundFields || 1) * 10_000) / 10_000,
    junk0: first.junk,
  };
}

/** What of a book's numbers fell below its bars. */
function belowBars(mine: UnknownReached, bar: UnknownReached): string[] {
  const below = (['headline', 'recall8', 'whole8', 'names8', 'fields8', 'precision8'] as const).filter((key) => mine[key] < bar[key]).map((key) => `${key} ${mine[key]} < ${bar[key]}`);
  if (mine.wrongNoDoubtShare8 > bar.wrongNoDoubtShare8) below.push(`wrongNoDoubtShare8 ${mine.wrongNoDoubtShare8} > ${bar.wrongNoDoubtShare8}`);
  if (mine.junk0 > bar.junk0) below.push(`junk0 ${mine.junk0} > ${bar.junk0}`);
  return below;
}

describe.skipIf(books.length === 0)('teaching books no shipped profile knows, against an outside truth', () => {
  const results: UnknownBookRun[] = [];
  const bars: Record<string, UnknownReached> = {};
  const work = { calls: 0, errors: 0, seconds: 0 };
  const started = performance.now();

  afterAll(() => {
    if (!results.length) return;
    work.seconds = (performance.now() - started) / 1000;
    const text = unknownReport(results, plan, work);
    console.log(text);
    if (process.env.ATLAS_UNKNOWN_REPORT) writeFileSync(process.env.ATLAS_UNKNOWN_REPORT, `${text}\n`);
    if (WRITE_BARS) writeFileSync(REACHED_FILE, `${JSON.stringify(Object.fromEntries(Object.entries(bars).sort()), null, 2)}\n`);
  });

  it.each(books.map((book) => [book.hash, book] as const))('%s', async (hash, truth) => {
    const began = performance.now();
    const setup = await unknownSetup(truth, templatesFor(truth), meanValues);
    expect(knownProfile(BUILT_IN_PROFILES, setup.book.facts), `${hash}: a shipped profile knows it`).toBeNull();
    const self = scoreRead(truthReading(truth.statblocks), truth, meanValues);
    expect([self.found, self.whole, self.names, self.right, self.junk], `${hash}: the truth read as itself scores below full marks`).toEqual([self.truths, self.truths, self.truths, self.fields, 0]);
    const truthBook = plan.learners.includes('oracle') ? withTruthRecords(setup) : setup;
    const runs: Partial<Record<UnknownLearnerName, Partial<Record<Policy, UnknownRun>>>> = Object.fromEntries(plan.learners.map((name) => {
      const learner = unknownLearner(name, wanted(truth));
      return [name, Object.fromEntries(plan.policies.map((policy) => [policy, runUnknown(name === 'oracle' ? truthBook : setup, learner, policy, hash)]))];
    }));
    const all = plan.learners.flatMap((name) => plan.policies.flatMap((policy) => runs[name]?.[policy] ?? []));
    work.calls += all.reduce((sum, run) => sum + run.teachings.length, 0);
    const errors = all.flatMap((run) => run.errors);
    work.errors += errors.length;
    const suggest = runs.learner?.suggest;
    if (!suggest) throw new Error('the plan leaves out the learner under test under suggest');
    const mine = reachedOf(suggest);
    const bar = reached[hash];
    const below = bar ? belowBars(mine, bar) : [];
    const start = suggest.teachings[Math.min(CURVE, suggest.teachings.length) - 1] ?? { boxes: [], answers: [] };
    const fixRuns: Record<string, Record<string, ReturnType<typeof runFixes>>> = {};
    for (const [learner, policy] of plan.fixes) (fixRuns[learner] ??= {})[policy] = runFixes(setup, start, learner, policy, fixLearnerUnderTest);
    const book = { hash, system: truth.system, routed: setup.first ? 'text' : 'scan', pages: setup.pages, covered: truth.covered?.size ?? null, lookAlikes: truth.statblocks.length - wanted(truth).length, runs, fixRuns: fixRuns as FixRuns } as const;
    results.push({ ...book, bar: !bar ? 'no bar' : below.length ? below.join('; ') : 'held', seconds: (performance.now() - began) / 1000 });
    expect(errors, `${hash}: the learners broke their contract`).toEqual([]);

    const fixed = book.fixRuns.learner?.['first-wrong']?.teachings ?? [];
    const asked = [...suggest.teachings.slice(0, 3), ...fixed.slice(0, 2)];
    const worker = await workerReplies(setup, asked);
    expect(JSON.stringify(worker.first), `${hash}: the worker reads the book otherwise at step 0`).toBe(JSON.stringify(setup.first));
    worker.steps.forEach((reply, at) => {
      const teaching = asked[at];
      if (teaching) expect(JSON.stringify(reply), `${hash}: the worker teaches otherwise at its ${at + 1}. teaching`).toBe(JSON.stringify(teachStep(setup, teaching)));
    });
    for (const name of ['oracle', 'frames'] as const) {
      const step = runs[name]?.suggest?.steps[1];
      // The product's frames may frame a look-alike the truth calls junk; only the oracle must frame nothing else.
      if (step && step.truths > 0) expect([step.found, step.whole, name === 'oracle' ? step.junk : 0], `${hash}: the truth's own boxes are not found whole through the product's frames (${name})`).toEqual([step.truths, step.truths, 0]);
    }

    bars[hash] = mine;
    console.log(`${hash}: reached ${JSON.stringify({ [hash]: mine })}`);
    if (!WRITE_BARS) expect(below, `${hash}: below its bars in text-lab/unknown/reached.json`).toEqual([]);
  }, 1_800_000);

  it.skipIf(only.length > 0 || QUICK)('tells the oracle from the broken learner under every policy', () => {
    for (const policy of POLICIES) expect(headlineOf(pooledSteps(results, 'oracle', policy))).toBeGreaterThan(headlineOf(pooledSteps(results, 'broken', policy)));
  });

  it.skipIf(only.length > 0 || QUICK)('tells fixes that do something from none, the baseline from the ceiling and from a broken learner', () => {
    const trivial = pooledFixSteps(results, 'trivial', 'first-wrong');
    const nothing = fixHeadlineOf(trivial.map(() => trivial[0] ?? emptyReadScore()));
    const baseline = fixHeadlineOf(trivial);
    expect(baseline).toBeGreaterThan(nothing);
    expect(baseline).toBeLessThan(fixHeadlineOf(pooledFixSteps(results, 'ceiling', 'oracle')));
    expect(fixHeadlineOf(pooledFixSteps(results, 'broken', 'first-wrong'))).toBeLessThan(baseline);
  });

  it.skipIf(only.length > 0)('fixes no worse with the learner under test than with each fix set alone, carries few more wrong values, and no fix step keeps the user waiting', () => {
    const learner = pooledFixSteps(results, 'learner', 'first-wrong');
    const trivial = pooledFixSteps(results, 'trivial', 'first-wrong');
    expect(fixHeadlineOf(learner)).toBeGreaterThanOrEqual(fixHeadlineOf(trivial));
    expect(learner[FIX_CURVE]?.carriedWrong ?? 0, 'wrong values the fixes brought, learner under test against each fix set alone').toBeLessThanOrEqual((trivial[FIX_CURVE]?.carriedWrong ?? 0) + CARRIED_WRONG_SLACK);
    const slowest = Math.max(0, ...results.flatMap((book) => book.fixRuns.learner?.['first-wrong']?.slowest ?? []));
    expect(slowest, `the slowest fix step, in ms (wall clock: run it on a machine under its normal load, see uptime)`).toBeLessThan(FIX_STEP_MS);
  });
});
