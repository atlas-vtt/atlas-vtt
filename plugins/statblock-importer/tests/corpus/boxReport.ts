import { LEARNERS, type LearnerName } from './boxLearners';
import { CURVE, MAX_ACTIONS, type PolicyRun } from './boxRun';
import { addBoxScore, emptyBoxScore, fieldShare, type BoxScore } from './boxScore';
import type { TruthCheck } from './boxTruth';
import { ACTION_KINDS, POLICIES, type Policy } from './boxUser';

/**
 * The box teach harness's printout: the work done and its errors, how far the truth's boxes hold,
 * the headline (fields right of every statblock of the truth, averaged over the first `CURVE` user
 * actions) per learner and policy, the curves, when each learner stopped and whether too early, the
 * split statblocks on their own, and the learner under test per Book. Totals are over the Books every
 * learner ran on.
 */

export interface BookBoxRun {
  readonly hash: string;
  readonly truth: TruthCheck;
  readonly runs: Partial<Record<LearnerName, Readonly<Record<Policy, PolicyRun>>>>;
}

/** A stop with fewer of the statblocks found than this is too early. */
export const FALSE_STOP_RECALL = 0.97;
const KS = Array.from({ length: CURVE }, (_, at) => at + 1);

const share = (part: number, whole: number): number => (whole ? part / whole : 0);
const pct = (part: number, whole: number): string => (whole ? `${((100 * part) / whole).toFixed(1)}` : '—');

function complete(books: readonly BookBoxRun[]): BookBoxRun[] {
  return books.filter((book) => LEARNERS.every((name) => book.runs[name]));
}

export function totalAt(books: readonly BookBoxRun[], learner: LearnerName, policy: Policy, k: number): BoxScore {
  const total = emptyBoxScore();
  for (const book of complete(books)) {
    const step = book.runs[learner]?.[policy].steps[k - 1];
    if (step) addBoxScore(total, step);
  }
  return total;
}

/** Fields right of every statblock of the truth (junk charged), averaged over the first `CURVE` actions. */
export function fieldsAuc(steps: readonly BoxScore[]): number {
  return KS.reduce((sum, k) => sum + fieldShare(steps[k - 1] ?? emptyBoxScore()), 0) / CURVE;
}

export function totalAuc(books: readonly BookBoxRun[], learner: LearnerName, policy: Policy): number {
  return fieldsAuc(KS.map((k) => totalAt(books, learner, policy, k)));
}

function settleOf(run: PolicyRun): { at: number | null; score: BoxScore | undefined; falseStop: boolean } {
  const score = run.settledAt === null ? undefined : run.steps[run.settledAt - 1];
  return { at: run.settledAt, score, falseStop: Boolean(score && share(score.found, score.goldens) < FALSE_STOP_RECALL) };
}

function medianOf(values: readonly number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? String(sorted[Math.floor((sorted.length - 1) / 2)]) : '—';
}

function curve(books: readonly BookBoxRun[], cell: (score: BoxScore) => string): string[] {
  return LEARNERS.flatMap((learner) => POLICIES.map((policy) => `| ${learner} | ${policy} | ${KS.map((k) => cell(totalAt(books, learner, policy, k))).join(' | ')} |`));
}

function truthRows(books: readonly BookBoxRun[]): string[] {
  return books.map(({ hash, truth }) => `| ${hash} | ${truth.statblocks} | ${truth.split} | ${truth.unnamed} | ${truth.agree}/${truth.paired} | ${truth.medianIou.toFixed(3)} | ${truth.nearestMax.toFixed(3)} | ${truth.frames ? `${truth.inFrame}/${truth.frames}` : '—'} |`);
}

function settleRows(books: readonly BookBoxRun[]): string[] {
  return LEARNERS.flatMap((learner) => POLICIES.map((policy) => {
    const settles = complete(books).map((book) => settleOf(book.runs[learner]?.[policy] as PolicyRun));
    const stopped = settles.filter((each) => each.at !== null);
    const fallback = stopped.reduce((sum, each) => sum + (each.score ? each.score.foundFields - each.score.fieldsRight : 0), 0);
    const missing = stopped.reduce((sum, each) => sum + (each.score ? each.score.goldens - each.score.found : 0), 0);
    return `| ${learner} | ${policy} | ${stopped.length}/${settles.length} | ${medianOf(stopped.map((each) => each.at ?? 0))} | ${settles.filter((each) => each.falseStop).length} | ${fallback} | ${missing} |`;
  }));
}

function bookRows(books: readonly BookBoxRun[], learner: LearnerName, policy: Policy): string[] {
  return complete(books).map((book) => {
    const run = book.runs[learner]?.[policy] as PolicyRun;
    const at = (k: number): BoxScore => run.steps[k - 1] ?? emptyBoxScore();
    const stop = settleOf(run);
    const fallback = stop.score ? `${stop.score.foundFields - stop.score.fieldsRight} / ${stop.score.goldens - stop.score.found}` : '—';
    return `| ${book.hash} | ${at(1).goldens} | ${[1, 2, 4, 8].map((k) => pct(at(k).found, at(k).goldens)).join(' | ')} | ${(100 * fieldShare(at(CURVE))).toFixed(1)} | ${pct(at(CURVE).right, at(CURVE).candidates)} | ${fieldsAuc(run.steps).toFixed(4)} | ${stop.at ?? `>${MAX_ACTIONS}`} | ${stop.falseStop ? 'yes' : 'no'} | ${fallback} |`;
  });
}

export function work(books: readonly BookBoxRun[]): { books: number; statblocks: number; split: number; actions: number; calls: number; errors: string[] } {
  const runs = books.flatMap((book) => LEARNERS.flatMap((name) => POLICIES.flatMap((policy) => (book.runs[name] ? [book.runs[name][policy]] : []))));
  return {
    books: books.length,
    statblocks: books.reduce((sum, book) => sum + book.truth.statblocks, 0),
    split: books.reduce((sum, book) => sum + book.truth.split, 0),
    actions: runs.reduce((sum, run) => sum + ACTION_KINDS.reduce((all, kind) => all + run.actions[kind], 0), 0),
    calls: runs.reduce((sum, run) => sum + run.calls, 0),
    errors: books.flatMap((book) => LEARNERS.flatMap((name) => POLICIES.flatMap((policy) => (book.runs[name]?.[policy].errors ?? []).map((error) => `${book.hash} ${name} ${policy}: ${error}`)))),
  };
}

export function separated(books: readonly BookBoxRun[]): boolean {
  return POLICIES.every((policy) => totalAuc(books, 'oracle', policy) > totalAuc(books, 'learner', policy) && totalAuc(books, 'learner', policy) > totalAuc(books, 'null', policy));
}

export function report(books: readonly BookBoxRun[]): string {
  const done = work(books);
  const at8 = (learner: LearnerName, policy: Policy): BoxScore => totalAt(books, learner, policy, CURVE);
  const mix = Object.fromEntries(ACTION_KINDS.map((kind) => [kind, complete(books).reduce((sum, book) => sum + (book.runs.learner?.suggest.actions[kind] ?? 0), 0)]));
  const kHead = KS.map((k) => `k=${k}`).join(' | ');
  const kRule = KS.map(() => '---').join('|');
  return [
    `Work: ${done.books} books (${complete(books).length} with every learner), ${done.statblocks} statblocks of the truth (${done.split} split), ${done.actions} user actions, ${done.calls} learner calls. Errors: ${done.errors.length}`,
    '',
    'Truth boxes: statblocks, split, boxed by the name alone, agreeing with their detected record (matches / paired), median IoU with it, nearest other record (max IoU, must stay under 0.5), inside the maker\'s frame',
    '| book | statblocks | split | name only | agree | median IoU | nearest other | in frame |',
    '|---|---|---|---|---|---|---|---|',
    ...truthRows(books),
    '',
    `Headline: fields right of all statblocks of the truth, mean over k = 1..${CURVE} user actions (found and read right; a statblock not found counts all its fields wrong, a candidate that is none counts as a statblock with every field wrong)`,
    `| learner | ${POLICIES.join(' | ')} |`,
    `|---|${POLICIES.map(() => '---').join('|')}|`,
    ...LEARNERS.map((learner) => `| ${learner} | ${POLICIES.map((policy) => totalAuc(books, learner, policy).toFixed(4)).join(' | ')} |`),
    `Separation oracle > learner > null under every policy: ${separated(books) ? 'yes' : 'NO'}`,
    '',
    'Statblocks found (recall %) after k user actions',
    `| learner | policy | ${kHead} |`, `|---|---|${kRule}|`, ...curve(books, (score) => pct(score.found, score.goldens)),
    '',
    'Fields right of all statblocks of the truth, junk charged (%), after k user actions',
    `| learner | policy | ${kHead} |`, `|---|---|${kRule}|`, ...curve(books, (score) => (100 * fieldShare(score)).toFixed(1)),
    '',
    `At k = ${CURVE}: precision, statblocks wholly right, fields right of those found, values wrong without a doubt; split statblocks: found and fields right`,
    '| learner | policy | precision % | wholly right | fields of found % | wrong, no doubt | split found | split fields % |',
    '|---|---|---|---|---|---|---|---|',
    ...LEARNERS.flatMap((learner) => POLICIES.map((policy) => {
      const score = at8(learner, policy);
      return `| ${learner} | ${policy} | ${pct(score.right, score.candidates)} | ${score.whole}/${score.goldens} | ${pct(score.fieldsRight, score.foundFields)} | ${score.wrongNoDoubt} | ${score.split.found}/${score.split.goldens} | ${pct(score.split.fieldsRight, score.split.fields)} |`;
    })),
    '',
    `Stopping: books where the learner settled within ${MAX_ACTIONS} actions, median actions to settle, false stops (settled with recall < ${FALSE_STOP_RECALL * 100} %), and at the stop the fields-fix fallback (fields of found statblocks still wrong, fixed by hand) and statblocks still missing`,
    '| learner | policy | settled | median actions | false stops | fields to fix | statblocks missing |',
    '|---|---|---|---|---|---|---|',
    ...settleRows(books),
    '',
    `The learner under test, per book, policy suggest: recall % after 1, 2, 4 and ${CURVE} actions, fields right %, precision %, headline, settled at, false stop, at the stop fields to fix / statblocks missing`,
    '| book | statblocks | k=1 | k=2 | k=4 | k=8 | fields | precision | headline | settled | false stop | fix / missing |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...bookRows(books, 'learner', 'suggest'),
    '',
    `The learner under test, policy pick-book (same columns)`,
    '| book | statblocks | k=1 | k=2 | k=4 | k=8 | fields | precision | headline | settled | false stop | fix / missing |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...bookRows(books, 'learner', 'pick-book'),
    '',
    `Actions the user took for the learner under test, policy suggest, first ${CURVE} per book: ${ACTION_KINDS.map((kind) => `${kind} ${mix[kind]}`).join(', ')}`,
    ...done.errors.slice(0, 20).map((error) => `ERROR ${error}`),
  ].join('\n');
}
