import { FIX_CURVE, type FixLearnerName, type FixRun } from './unknownFixRun';
import type { FixPolicy } from './unknownFixUser';
import { addReadScore, emptyReadScore, fixShare, type ReadScore } from './unknownScore';

/**
 * The fix curve's part of the unknown-book printout: the fix headline per learner and policy, the
 * curves, how many fixes it takes to reach 80 % and 90 % of found statblocks' values, what became of
 * the fixes, and one row per book for the learner under test under `first-wrong`.
 */

export type FixRuns = Readonly<Partial<Record<FixLearnerName, Readonly<Partial<Record<FixPolicy, FixRun>>>>>>;

export interface FixBookRun {
  readonly hash: string;
  readonly fixRuns: FixRuns;
}

/** The runs every book makes: the learner under test under both policies, and the learners it is told from. */
export const FIX_PLAN: readonly (readonly [FixLearnerName, FixPolicy])[] = [['learner', 'first-wrong'], ['learner', 'oracle'], ['learner', 'suggest'], ['trivial', 'first-wrong'], ['broken', 'first-wrong'], ['ceiling', 'oracle']];
export const FIX_PLAN_QUICK: readonly (readonly [FixLearnerName, FixPolicy])[] = [['learner', 'first-wrong'], ['trivial', 'first-wrong']];

const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
const head = (cells: readonly string[]): string => `${row(cells)}\n${row(cells.map(() => '---'))}`;
const pc = (value: number): string => (100 * value).toFixed(1);

/** The fix headline: values right of all statblocks (junk and values read into empty fields charged, `fixShare`), mean over fixes 0 … `FIX_CURVE`. */
export function fixHeadlineOf(steps: readonly ReadScore[]): number {
  const curve = steps.slice(0, FIX_CURVE + 1);
  return curve.length ? curve.reduce((sum, step) => sum + fixShare(step), 0) / curve.length : 0;
}

/** The share of found statblocks' values right, values read into empty fields charged. */
export function foundShare(score: ReadScore): number {
  const all = score.foundFields + score.overfilled;
  return all ? score.right / all : 0;
}

/** The fixes it took to reach `share` of found statblocks' values right; `null`: not within the curve. */
export function fixesTo(steps: readonly ReadScore[], share: number): number | null {
  const at = steps.slice(0, FIX_CURVE + 1).findIndex((step) => foundShare(step) >= share);
  return at < 0 ? null : at;
}

export function pooledFixSteps(books: readonly FixBookRun[], learner: FixLearnerName, policy: FixPolicy): ReadScore[] {
  return Array.from({ length: FIX_CURVE + 1 }, (_, step) => {
    const total = emptyReadScore();
    for (const book of books) {
      const score = book.fixRuns[learner]?.[policy]?.steps[step];
      if (score) addReadScore(total, score);
    }
    return total;
  });
}

const within = (fixes: number | null): string => (fixes === null ? `not within ${FIX_CURVE}` : String(fixes));

export function fixReport(books: readonly FixBookRun[], plan: readonly (readonly [FixLearnerName, FixPolicy])[]): string[] {
  const out: string[] = ['', `Fix headline: values right of all statblocks wanted (junk and values read into fields the truth holds empty charged), mean over fixes f = 0..${FIX_CURVE} after the box curve (f = 0: boxes only)`];
  out.push(head(['learner', 'policy', 'fix headline', `values right f=${FIX_CURVE} %`, `found right f=0 %`, `found right f=${FIX_CURVE} %`, 'fixes to 80 % of found', 'fixes to 90 % of found', 'reach kind / statblock / none', `read into empty f=0 / f=${FIX_CURVE}`, `wrong carried f=${FIX_CURVE}`, 'slowest step ms']));
  for (const [learner, policy] of plan) {
    const steps = pooledFixSteps(books, learner, policy);
    const runs = books.flatMap((book) => book.fixRuns[learner]?.[policy] ?? []);
    const reach = (['kind', 'statblock', 'none'] as const).map((kind) => runs.reduce((sum, run) => sum + run.reach[kind], 0)).join(' / ');
    const slowest = Math.max(0, ...runs.map((run) => run.slowest));
    out.push(row([learner, policy, fixHeadlineOf(steps).toFixed(4), pc(fixShare(steps[FIX_CURVE] ?? emptyReadScore())), pc(foundShare(steps[0] ?? emptyReadScore())), pc(foundShare(steps[FIX_CURVE] ?? emptyReadScore())), within(fixesTo(steps, 0.8)), within(fixesTo(steps, 0.9)), reach, `${steps[0]?.overfilled ?? 0} / ${steps[FIX_CURVE]?.overfilled ?? 0}`, steps[FIX_CURVE]?.carriedWrong ?? 0, slowest.toFixed(0)]));
  }
  out.push('', 'Values right, junk and empty fields charged (%) after f fixes', head(['learner', 'policy', ...Array.from({ length: FIX_CURVE + 1 }, (_, f) => `f=${f}`)]));
  for (const [learner, policy] of plan) out.push(row([learner, policy, ...pooledFixSteps(books, learner, policy).map((step) => pc(fixShare(step)))]));
  out.push('', `Per book, learner under test, first-wrong: fix headline (trivial beside it), values right at f = 0 and ${FIX_CURVE}, found statblocks' values right at f = 0 and ${FIX_CURVE}, fixes to 80 % / 90 % of found, reach, values read into empty fields at f = 0 and ${FIX_CURVE}, wrong values fixes brought at f = ${FIX_CURVE} (trivial beside it), slowest step`);
  out.push(head(['book', 'fix headline', 'trivial', 'right f=0', `right f=${FIX_CURVE}`, 'found f=0', `found f=${FIX_CURVE}`, 'to 80', 'to 90', 'reach k/s/n', 'empty f=0/8', 'carried wrong', 'ms']));
  for (const book of books) {
    const run = book.fixRuns.learner?.['first-wrong'];
    if (!run) continue;
    const first = run.steps[0] ?? emptyReadScore();
    const last = run.steps[FIX_CURVE] ?? emptyReadScore();
    const trivial = book.fixRuns.trivial?.['first-wrong'];
    out.push(row([book.hash, fixHeadlineOf(run.steps).toFixed(4), trivial ? fixHeadlineOf(trivial.steps).toFixed(4) : '-', pc(fixShare(first)), pc(fixShare(last)), pc(foundShare(first)), pc(foundShare(last)), within(fixesTo(run.steps, 0.8)), within(fixesTo(run.steps, 0.9)), `${run.reach.kind}/${run.reach.statblock}/${run.reach.none}`, `${first.overfilled}/${last.overfilled}`, `${last.carriedWrong}/${trivial?.steps[FIX_CURVE]?.carriedWrong ?? '-'}`, run.slowest.toFixed(0)]));
  }
  for (const book of books) {
    const last = book.fixRuns.learner?.['first-wrong']?.steps[FIX_CURVE];
    if (last?.overfilledNotes.length) out.push('', `${book.hash}, learner, first-wrong, f = ${FIX_CURVE}: values read into fields the truth holds empty`, ...last.overfilledNotes.map((note) => `- ${note}`));
    if (last?.carriedWrongNotes.length) out.push('', `${book.hash}, learner, first-wrong, f = ${FIX_CURVE}: wrong values fixes brought`, ...last.carriedWrongNotes.map((note) => `- ${note}`));
  }
  return out;
}
