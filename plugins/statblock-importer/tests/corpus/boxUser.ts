import type { Rect } from '../../src/geometry/rect';
import type { BoxAnswer, BoxedStatblock, BoxLearning } from '../../src/textReader/teach/boxes/boxTypes';
import { assign, groundIou } from './boxMatch';

/**
 * The user teaching a Book by boxes, the truth standing in for their eye. They draw a statblock as
 * its parts with a little room around the ink. Three policies: they pick the statblocks themselves,
 * in book order or at random (a fixed seed), among those they have not boxed yet; or they answer
 * what the learner suggests (`next`): yes when it is a statblock as boxed, adjust when it covers a
 * statblock not found yet but not as that statblock's boxes, no otherwise. With nothing suggested
 * they box the first statblock in book order that nothing found yet.
 */

export type Policy = 'pick-book' | 'pick-random' | 'suggest';
export const POLICIES: readonly Policy[] = ['pick-book', 'pick-random', 'suggest'];
export type ActionKind = 'box' | 'yes' | 'adjust' | 'no';
export const ACTION_KINDS: readonly ActionKind[] = ['box', 'yes', 'adjust', 'no'];

/** Points of room a user leaves around the ink. */
const USER_ROOM = 4;
/** A suggestion sharing this much ground with a statblock not found yet is that statblock, boxed wrong. */
const ADJUST_MIN = 0.1;

export interface Session {
  readonly boxes: BoxedStatblock[];
  readonly answers: BoxAnswer[];
  /** Truths the user drew themselves, by index. */
  readonly boxed: Set<number>;
}

function drawn(statblock: BoxedStatblock): BoxedStatblock {
  const room = ([x0, y0, x1, y1]: Rect): Rect => [x0 - USER_ROOM, y0 - USER_ROOM, x1 + USER_ROOM, y1 + USER_ROOM];
  return { parts: statblock.parts.map((part) => ({ page: part.page, rect: room(part.rect) })) };
}

export function sameBoxes(a: BoxedStatblock, b: BoxedStatblock): boolean {
  return a.parts.length === b.parts.length && a.parts.every((part, at) => b.parts[at]?.page === part.page && part.rect.every((value, side) => b.parts[at]?.rect[side] === value));
}

/** A small seeded generator (mulberry32), so the random order is the same on every run. */
export function seeded(seed: string): () => number {
  let state = [...seed].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function box(session: Session, truths: readonly BoxedStatblock[], at: number | undefined): ActionKind | null {
  const truth = at === undefined ? undefined : truths[at];
  if (at === undefined || !truth) return null;
  session.boxes.push(drawn(truth));
  session.boxed.add(at);
  return 'box';
}

/** Each truth a candidate is, by its index, and the candidate's index. */
export type FoundBy = (candidates: readonly BoxedStatblock[], truths: readonly BoxedStatblock[]) => Map<number, number>;

/** What of a learning the user looks at. */
export type Asked = Pick<BoxLearning, 'candidates' | 'next'>;

function answer(session: Session, truths: readonly BoxedStatblock[], learning: Asked, next: BoxedStatblock, foundBy: FoundBy): ActionKind {
  const found = foundBy(learning.candidates, truths);
  const index = learning.candidates.findIndex((candidate) => sameBoxes(candidate, next));
  if ([...found.values()].includes(index)) {
    session.answers.push({ candidate: next, verdict: 'yes' });
    return 'yes';
  }
  let best: number | null = null;
  let most = ADJUST_MIN;
  for (const [at, truth] of truths.entries()) {
    const iou = groundIou(next, truth);
    if (!found.has(at) && iou >= most) {
      best = at;
      most = iou;
    }
  }
  const truth = best === null ? undefined : truths[best];
  if (best === null || !truth) {
    session.answers.push({ candidate: next, verdict: 'no' });
    return 'no';
  }
  session.answers.push({ candidate: next, verdict: 'adjust', to: drawn(truth) });
  session.boxed.add(best);
  return 'adjust';
}

/** The user's next action under `policy`, applied to the session; `null` when they have nothing left to do. `foundBy` judges which truths the candidates are. */
export function act(policy: Policy, truths: readonly BoxedStatblock[], session: Session, learning: Asked | null, random: () => number, foundBy: FoundBy = assign): ActionKind | null {
  const left = truths.flatMap((_, at) => (session.boxed.has(at) ? [] : [at]));
  if (policy === 'pick-book') return box(session, truths, left[0]);
  if (policy === 'pick-random') return box(session, truths, left[Math.floor(random() * left.length)]);
  if (learning?.next) return answer(session, truths, learning, learning.next, foundBy);
  const found = learning ? foundBy(learning.candidates, truths) : new Map<number, number>();
  return box(session, truths, left.find((at) => !found.has(at)));
}
