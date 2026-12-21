import { CURVE, MAX_ACTIONS } from './boxRun';
import type { Policy } from './boxUser';
import type { UnknownLearnerName } from './unknownLearners';
import { FAILURES } from './unknownMatch';
import type { UnknownRun } from './unknownRun';
import { addReadScore, emptyReadScore, fieldShare, type ReadScore } from './unknownScore';
import { fixReport, type FixRuns } from './unknownFixReport';
import type { FixLearnerName } from './unknownFixRun';
import type { FixPolicy } from './unknownFixUser';

/**
 * The printout of the unknown-book suite: the work done and its errors, the headline per learner and
 * policy, curves, segmentation and values at `CURVE` actions, the user's effort, one row per book for
 * the learner under test, and per book what goes wrong. The examples quote the books, so the
 * printout goes to the corpus folder, never into the repository.
 */

export interface UnknownBookRun {
  readonly hash: string;
  /** The game system as the truth labels it. */
  readonly system: string | null;
  /** The reader the book's first reading goes to: the text reader's rules, or the scan reader where they read nothing. */
  readonly routed: 'text' | 'scan';
  readonly pages: number;
  /** Pages the truth covers; null where it covers the whole book. */
  readonly covered: number | null;
  readonly lookAlikes: number;
  /** How the learner under test stands to the book's bars: `held`, `no bar`, or what fell below. */
  readonly bar: string;
  readonly seconds: number;
  /** The runs made: every learner and policy, or under `ATLAS_UNKNOWN_QUICK` the learner under test with suggest. */
  readonly runs: Readonly<Partial<Record<UnknownLearnerName, Readonly<Partial<Record<Policy, UnknownRun>>>>>>;
  /** The fix curves after the learner under test's box curve under suggest. */
  readonly fixRuns: FixRuns;
}

/** The learners and policies every book was run with. */
export interface UnknownPlan {
  readonly learners: readonly UnknownLearnerName[];
  readonly policies: readonly Policy[];
  readonly fixes: readonly (readonly [FixLearnerName, FixPolicy])[];
}

const pc = (part: number, whole: number): string => (whole ? (100 * part / whole).toFixed(1) : '—');
const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
const head = (cells: readonly string[]): string => `${row(cells)}\n${row(cells.map(() => '---'))}`;

/** The headline of a run: values right of all statblocks (junk charged), mean over steps 0 … `CURVE`. */
export function headlineOf(steps: readonly ReadScore[]): number {
  const curve = steps.slice(0, CURVE + 1);
  return curve.length ? curve.reduce((sum, step) => sum + fieldShare(step), 0) / curve.length : 0;
}

/** Step by step, the books' scores added up. */
export function pooledSteps(books: readonly UnknownBookRun[], learner: UnknownLearnerName, policy: Policy): ReadScore[] {
  return Array.from({ length: MAX_ACTIONS + 1 }, (_, step) => {
    const total = emptyReadScore();
    for (const book of books) {
      const score = book.runs[learner]?.[policy]?.steps[step];
      if (score) addReadScore(total, score);
    }
    return total;
  });
}

/** Whether the run stopped with statblocks the user wants still unfound. */
export function falseStop(run: UnknownRun): boolean {
  const at = run.settledAt === null ? undefined : run.steps[run.settledAt];
  return at !== undefined && at.found < at.truths;
}

function precision(score: ReadScore): number {
  return score.found + score.junk ? score.found / (score.found + score.junk) : 1;
}

function effort(run: UnknownRun): string {
  return run.settledAt === null ? 'never' : String(run.settledAt);
}

function bookRow(book: UnknownBookRun): string {
  const run = book.runs.learner?.suggest;
  if (!run) return row([book.hash, book.system ?? '—', book.routed, '—']);
  const first = run.steps[0] ?? emptyReadScore();
  const at = run.steps[CURVE] ?? emptyReadScore();
  const pages = book.covered === null ? `all ${book.pages}` : `${book.covered}/${book.pages}`;
  return row([book.hash, book.system ?? '—', book.routed, pages, at.truths, headlineOf(run.steps).toFixed(4), pc(at.found, at.truths), pc(at.whole, at.truths), pc(at.names, at.truths), (100 * fieldShare(at)).toFixed(1), (100 * precision(at)).toFixed(1), first.junk, effort(run), falseStop(run) ? 'yes' : 'no', book.bar, book.seconds.toFixed(1)]);
}

export function unknownReport(books: readonly UnknownBookRun[], plan: UnknownPlan, work: { readonly calls: number; readonly errors: number; readonly seconds: number }): string {
  const { learners, policies } = plan;
  const out: string[] = [];
  const total = pooledSteps(books, 'learner', 'suggest')[0] ?? emptyReadScore();
  const sampled = books.filter((book) => book.covered !== null).length;
  out.push(`Work: ${books.length} books (${books.filter((book) => book.routed === 'scan').length} routed to the scan reader at step 0, ${sampled} with a truth of sampled pages), ${total.truths} statblocks wanted, ${books.reduce((sum, book) => sum + book.lookAlikes, 0)} look-alikes, ${total.fields} values; ${work.calls} teach steps run in ${work.seconds.toFixed(1)} s. Errors: ${work.errors}`);
  out.push('', 'Headline: values right of all statblocks wanted (found and right; junk frames charged), mean over steps k = 0..8 (k = 0: no box)');
  out.push(head(['learner', ...policies]));
  for (const learner of learners) out.push(row([learner, ...policies.map((policy) => headlineOf(pooledSteps(books, learner, policy)).toFixed(4))]));
  for (const [title, of] of [['Statblocks found (recall %)', (score: ReadScore): string => pc(score.found, score.truths)], ['Values right, junk charged (%)', (score: ReadScore): string => (100 * fieldShare(score)).toFixed(1)]] as const) {
    out.push('', `${title} after k actions`, head(['learner', 'policy', ...Array.from({ length: CURVE + 1 }, (_, k) => `k=${k}`)]));
    for (const learner of learners) for (const policy of policies) out.push(row([learner, policy, ...pooledSteps(books, learner, policy).slice(0, CURVE + 1).map(of)]));
  }
  out.push('', `At k = ${CURVE}: precision, framed whole, named right, values of found statblocks right, wrong without a doubt, junk frames, look-alikes framed`);
  out.push(head(['learner', 'policy', 'precision %', 'whole', 'names', 'values of found %', 'wrong, no doubt', 'junk', 'look-alikes']));
  for (const learner of learners) {
    for (const policy of policies) {
      const at = pooledSteps(books, learner, policy)[CURVE] ?? emptyReadScore();
      out.push(row([learner, policy, (100 * precision(at)).toFixed(1), `${at.whole}/${at.truths}`, `${at.names}/${at.truths}`, pc(at.right, at.foundFields), at.wrongNoDoubt, at.junk, at.lookAlikes]));
    }
  }
  out.push('', `Failures (suggest): statblocks per class at k = 0 and k = ${CURVE}; values wrong on found statblocks per key`);
  out.push(head(['learner', 'k', ...FAILURES, 'values wrong per key']));
  for (const [learner, k] of [['learner', 0], ['learner', CURVE], ['oracle', CURVE]] as const) {
    if (!learners.includes(learner)) continue;
    const at = pooledSteps(books, learner, 'suggest')[k] ?? emptyReadScore();
    out.push(row([learner, k, ...FAILURES.map((kind) => at.failures[kind]), JSON.stringify(at.misses)]));
  }
  out.push('', 'Effort: books where the learner settled within 12 actions, actions to settle per book, false stops (settled with statblocks unfound), actions by kind within 8');
  out.push(head(['learner', 'policy', 'settled', 'actions to settle', 'false stops', 'box / yes / adjust / no']));
  for (const learner of learners) {
    for (const policy of policies) {
      const runs = books.flatMap((book) => book.runs[learner]?.[policy] ?? []);
      const kinds = (['box', 'yes', 'adjust', 'no'] as const).map((kind) => runs.reduce((sum, run) => sum + run.actions[kind], 0));
      out.push(row([learner, policy, `${runs.filter((run) => run.settledAt !== null).length}/${runs.length}`, runs.map(effort).join(' '), runs.filter(falseStop).length, kinds.join(' / ')]));
    }
  }
  out.push('', `Per book, learner under test, policy suggest: system, route at k = 0, pages the truth covers, statblocks wanted, headline, at k = ${CURVE} recall, framed whole, named right, values right (junk charged) and precision in %, junk frames at k = 0, settled at, false stop, bars, seconds to lay it out and run it`);
  out.push(head(['book', 'system', 'route', 'pages', 'wanted', 'headline', 'recall 8', 'whole 8', 'names 8', 'fields 8', 'precision 8', 'junk 0', 'settled', 'false stop', 'bar', 's']));
  for (const book of books) out.push(bookRow(book));
  out.push(...fixReport(books, plan.fixes));
  for (const book of books) {
    for (const k of [0, CURVE]) {
      const notes = book.runs.learner?.suggest?.steps[k]?.notes ?? [];
      if (notes.length) out.push('', `${book.hash}, learner, suggest, k = ${k}: what is wrong`, ...notes.map((note) => `- ${note}`));
    }
  }
  return out.join('\n');
}
