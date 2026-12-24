import { isBuiltInProfileId, parseProfile } from '../../src/profiles/profileValidation';
import type { BoxLearner, BoxLearning } from '../../src/textReader/teach/boxes/boxTypes';
import { scoreLearning, type BoxScore } from './boxScore';
import type { BoxSetup } from './boxSetup';
import { act, ACTION_KINDS, sameBoxes, seeded, type ActionKind, type Policy, type Session } from './boxUser';

/**
 * One learner taught one Book under one policy: after each user action the learner learns again
 * from every box and answer so far, and what it gives is scored. The run goes on past the learner's
 * own stop (`settled`) so the curves compare learners action for action, and records when it first
 * stopped. Every learning is held to the learner's contract; what breaks it is an error of the run.
 */

/** Actions a run goes to: the curves show the first `CURVE`, a stop is looked for up to `MAX_ACTIONS`. */
export const MAX_ACTIONS = 12;
export const CURVE = 8;

export interface PolicyRun {
  /** The score after 1 … `MAX_ACTIONS` actions; once the user has nothing left to do, the last repeats. */
  readonly steps: readonly BoxScore[];
  /** The first action after which the learner said it had settled. */
  readonly settledAt: number | null;
  /** Actions of each kind within the first `CURVE`. */
  readonly actions: Readonly<Record<ActionKind, number>>;
  readonly calls: number;
  readonly errors: readonly string[];
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

/** What in a learning breaks the learner's contract. */
export function contractErrors(setup: Pick<BoxSetup, 'pages'>, learning: BoxLearning): string[] {
  const errors: string[] = [];
  const parsed = parseProfile(JSON.parse(JSON.stringify(learning.profile)));
  if (!parsed.profile) errors.push(`profile refused: ${parsed.problems.slice(0, 2).join(' ')}`);
  if (isBuiltInProfileId(learning.profile.id)) errors.push('profile claims a shipped profile\'s id');
  for (const candidate of learning.candidates) {
    if (!finite(candidate.certainty) || candidate.certainty < 0 || candidate.certainty > 1) errors.push(`certainty ${candidate.certainty}`);
    if (!candidate.parts.length) errors.push('a candidate without parts');
    for (const part of candidate.parts) {
      const [x0, y0, x1, y1] = part.rect;
      if (!Number.isInteger(part.page) || part.page < 0 || part.page >= setup.pages) errors.push(`page ${part.page}`);
      if (![x0, y0, x1, y1].every(finite) || x1 <= x0 || y1 <= y0) errors.push(`box ${part.rect.join(',')}`);
    }
  }
  const { next } = learning;
  if (next && !learning.candidates.some((candidate) => sameBoxes(candidate, next) && candidate.certainty === next.certainty)) errors.push('next is no candidate');
  return errors;
}

export function runPolicy(setup: BoxSetup, learner: BoxLearner, policy: Policy, seed: string): PolicyRun {
  const truths = setup.truths.map((truth) => truth.statblock);
  const session: Session = { boxes: [], answers: [], boxed: new Set() };
  const random = seeded(`${seed}:${policy}`);
  const steps: BoxScore[] = [];
  const actions = Object.fromEntries(ACTION_KINDS.map((kind) => [kind, 0])) as Record<ActionKind, number>;
  const errors: string[] = [];
  let learning: BoxLearning | null = null;
  let settledAt: number | null = null;
  let calls = 0;
  for (let step = 1; step <= MAX_ACTIONS; step++) {
    const kind = act(policy, truths, session, learning, random);
    if (!kind) break;
    if (step <= CURVE) actions[kind]++;
    try {
      learning = learner(setup.book, session.boxes, session.answers);
      calls++;
    } catch (error: unknown) {
      errors.push(`threw after ${step} actions: ${String(error)}`);
      break;
    }
    errors.push(...contractErrors(setup, learning));
    steps.push(scoreLearning(setup, learning));
    if (settledAt === null && learning.settled) settledAt = step;
  }
  if (learning) {
    const again = learner(setup.book, session.boxes, session.answers);
    calls++;
    if (JSON.stringify(again) !== JSON.stringify(learning)) errors.push('the same boxes and answers learnt something else');
  }
  const last = steps[steps.length - 1];
  while (last && steps.length < MAX_ACTIONS) steps.push(last);
  return { steps, settledAt, actions, calls, errors: [...new Set(errors)] };
}
