import type { BookLine } from '../../../src/detect/detectTypes';
import { boxesOf } from '../../../src/scanJob/book/ground';
import type { ReadStatblock } from '../../../src/scanJob/scanJobTypes';
import { sameStatblock, withAnswer, withFrame, withoutFixes, type BookTeaching } from '../../../src/teach/bookTeaching';
import type { BoxedStatblock } from '../../../src/textReader/teach/boxes/boxTypes';
import { statblockOverlap } from '../../../src/textReader/teach/boxes/recordParts';
import type { TextTeaching } from '../../../src/textReader/teach/teachBook';
import { allRight, dragRight, fixValue, right, slip } from './fixSteps';
import type { InventedBook, TruthStatblock } from './inventedBooks';
import { aboutOf, foundIn, type Fixed } from './ruleCheck';
import { pick, type Random } from './seeded';

export { pick, seeded, type Random } from './seeded';

/**
 * What a user does while teaching, drawn from a seed: answers the question asked (yes where it frames a statblock as
 * printed, a new box where it frames one otherwise, no where it frames none), boxes a statblock the reading missed, boxes
 * one in two parts, boxes again one found already (boxed, confirmed or read), fixes values (`fixSteps`), and takes back
 * any of these. The user tells the truth in every answer and box, and in every fix but the slips `fixSteps` names.
 */

export interface Step {
  readonly label: string;
  readonly teaching: BookTeaching;
  /** The truth statblock the step is about; `null` for a frame around none. */
  readonly about: number | null;
  /** The step takes something taught back: a take-back, or a fix in place of one of the same field on the same statblock. */
  readonly takenBack: boolean;
  /** The fix the step adds, and what the user meant it to set. */
  readonly fixed?: Fixed;
}

export interface Session {
  readonly book: InventedBook;
  readonly teaching: BookTeaching;
  readonly reply: TextTeaching;
  /** The statblocks the user sees now. */
  readonly shown: readonly ReadStatblock[];
  /** Every field key of the template the statblocks are read into, and the label it gives each. */
  readonly keys: readonly string[];
  readonly labels: Readonly<Record<string, string>>;
  /** The book's lines, whose words a drag takes. */
  readonly lines: readonly BookLine[];
}

const boxOf = (truth: TruthStatblock): BoxedStatblock => ({ parts: [{ page: truth.page, rect: truth.box }] });
const named = (session: Session, at: number | null): string => (at === null ? 'no statblock' : (session.book.truth[at]?.name ?? `#${at}`));

function step(session: Session, label: string, teaching: BookTeaching, about: number | null): Step | null {
  return teaching === session.teaching ? null : { label, teaching, about, takenBack: false };
}

function answer(session: Session): Step | null {
  const next = session.reply.learning.next;
  if (!next) return null;
  const candidate: BoxedStatblock = { parts: next.parts };
  const about = aboutOf(session.book, candidate);
  const truth = about === null ? null : session.book.truth[about];
  if (!truth) return step(session, 'no to the question about a frame around no statblock', withAnswer(session.teaching, { candidate, verdict: 'no' }), null);
  if (statblockOverlap(candidate, boxOf(truth)) >= 0.5) return step(session, `yes to the question about ${truth.name}`, withAnswer(session.teaching, { candidate, verdict: 'yes' }), about);
  const taught = withFrame(session.teaching, candidate, boxOf(truth));
  return step(session, `a new box for ${truth.name} in answer to the question`, taught, about);
}

/** The frame truth statblock `at` stands in on the screen, which a box around it takes over; `null` where none does. */
function shownAs(session: Session, at: number): BoxedStatblock | null {
  return session.shown.map(boxesOf).find((frame) => aboutOf(session.book, frame) === at) ?? null;
}

function missed(session: Session): number[] {
  const found = foundIn(session.book, session.shown);
  return session.book.truth.flatMap((_, at) => (found.has(at) ? [] : [at]));
}

function box(session: Session, random: Random): Step | null {
  const at = pick(random, missed(session));
  const truth = at === undefined ? undefined : session.book.truth[at];
  if (at === undefined || !truth) return null;
  const taught = withFrame(session.teaching, null, boxOf(truth));
  return step(session, `a box around ${truth.name}, which the reading missed`, taught, at);
}

/** A statblock found already boxed again a little larger, as a user who forgot boxing or confirming it does: most often one boxed or confirmed. */
function rebox(session: Session, random: Random): Step | null {
  const taught = [...session.teaching.boxes, ...session.teaching.answers.flatMap((each) => (each.verdict === 'yes' ? [each.candidate] : each.verdict === 'adjust' ? [each.to] : []))];
  const known = taught.flatMap((frame) => aboutOf(session.book, frame) ?? []);
  const found = [...foundIn(session.book, session.shown).keys()];
  const at = known.length > 0 && random() < 0.7 ? pick(random, known) : pick(random, found);
  const truth = at === undefined ? undefined : session.book.truth[at];
  if (at === undefined || !truth) return null;
  const [x0, y0, x1, y1] = truth.box;
  const boxed = withFrame(session.teaching, shownAs(session, at), { parts: [{ page: truth.page, rect: [x0 - 2, y0 - 2, x1 + 2, y1 + 2] }] });
  return step(session, `a box again around ${truth.name}, found already`, boxed, at);
}

/** A statblock the user has not boxed yet boxed as its upper half, then its lower half added as a second part: two steps. */
function split(session: Session, random: Random): Step[] {
  const boxed = new Set(session.teaching.boxes.flatMap((each) => aboutOf(session.book, each) ?? []));
  const open = session.book.truth.flatMap((_, at) => (boxed.has(at) ? [] : [at]));
  const left = missed(session).filter((at) => !boxed.has(at));
  const at = random() < 0.5 && left.length > 0 ? pick(random, left) : pick(random, open);
  const truth = at === undefined ? undefined : session.book.truth[at];
  if (at === undefined || !truth) return [];
  const [x0, y0, x1, y1] = truth.box;
  const middle = (y0 + y1) / 2;
  const upper: BoxedStatblock = { parts: [{ page: truth.page, rect: [x0, y0, x1, middle] }] };
  const first = withFrame(session.teaching, shownAs(session, at), upper);
  const second = withFrame(first, upper, { parts: [...upper.parts, { page: truth.page, rect: [x0, middle, x1, y1] }] });
  return [
    { label: `the upper half of ${truth.name} boxed`, teaching: first, about: at, takenBack: false },
    { label: `its lower half added as a second part`, teaching: second, about: at, takenBack: false },
  ];
}

/** What the teaching holds, each with the teaching without it. */
export function takeBacks(session: Session): { readonly label: string; readonly teaching: BookTeaching; readonly about: number | null }[] {
  const { teaching, book } = session;
  const frameOf = (statblock: BoxedStatblock): number | null => aboutOf(book, statblock);
  return [
    ...teaching.boxes.map((each) => ({ label: `took back the box around ${named(session, frameOf(each))}`, teaching: { ...teaching, boxes: teaching.boxes.filter((other) => other !== each) }, about: frameOf(each) })),
    ...teaching.answers.map((each) => ({ label: `took back the ${each.verdict} about ${named(session, frameOf(each.verdict === 'adjust' ? each.to : each.candidate))}`, teaching: { ...teaching, answers: teaching.answers.filter((other) => other !== each) }, about: frameOf(each.verdict === 'adjust' ? each.to : each.candidate) })),
    ...(teaching.fixes ?? []).filter((each) => each.value.kind !== 'right').map((each) => ({ label: `took back the ${each.value.kind} fix of ${each.key} of ${named(session, frameOf(each.statblock))}`, teaching: withoutFixes(teaching, (other) => other === each), about: frameOf(each.statblock) })),
    ...confirmed(teaching).map((frame) => ({ label: `took back what was confirmed of ${named(session, frameOf(frame))}`, teaching: withoutFixes(teaching, (other) => other.value.kind === 'right' && sameStatblock(other.statblock, frame)), about: frameOf(frame) })),
  ];
}

/** The frames of the statblocks values were confirmed of: a statblock's confirmations are taken back at once, as "All right" makes them. */
function confirmed(teaching: BookTeaching): BoxedStatblock[] {
  const frames = new Map<string, BoxedStatblock>();
  for (const fix of teaching.fixes ?? []) if (fix.value.kind === 'right') frames.set(JSON.stringify(fix.statblock), fix.statblock);
  return [...frames.values()];
}

function takeBack(session: Session, random: Random): Step | null {
  const chosen = pick(random, takeBacks(session));
  return chosen ? { ...chosen, takenBack: true } : null;
}

const one = (made: Step | null): Step[] => (made ? [made] : []);

const ACTIONS: Readonly<Record<string, (session: Session, random: Random) => Step[]>> = {
  answer: (session) => one(answer(session)),
  box: (session, random) => one(box(session, random)),
  rebox: (session, random) => one(rebox(session, random)),
  split,
  drag: (session, random) => one(fixValue(session, random, 'drag')),
  labelled: (session, random) => one(fixValue(session, random, 'labelled')),
  'drag-shown': (session, random) => one(dragRight(session, random, 'shown')),
  'drag-inside': (session, random) => one(dragRight(session, random, 'inside')),
  'drag-printed': (session, random) => one(dragRight(session, random, 'printed')),
  'word-more': (session, random) => one(slip(session, random, 'word-more')),
  'other-field': (session, random) => one(slip(session, random, 'other-field')),
  typed: (session, random) => one(fixValue(session, random, 'typed')),
  empty: (session, random) => one(fixValue(session, random, 'empty')),
  right: (session, random) => one(right(session, random)),
  'all-right': (session, random) => one(allRight(session, random)),
  'take-back': (session, random) => one(takeBack(session, random)),
};
/** The user answers twice as often as they do anything else. */
const DRAWN = ['answer', ...Object.keys(ACTIONS)];

/** The next thing the user does: one step, or two for a box drawn in two parts; none where nothing is left to do. */
export function nextSteps(session: Session, random: Random): Step[] {
  const order = [...DRAWN];
  for (let at = order.length - 1; at > 0; at--) {
    const other = Math.floor(random() * (at + 1));
    [order[at], order[other]] = [order[other] ?? '', order[at] ?? ''];
  }
  for (const action of order) {
    const steps = ACTIONS[action]?.(session, random) ?? [];
    if (steps.length > 0) return steps;
  }
  return [];
}

/** The truth statblocks what `teaching` holds is about. */
export function taughtAbout(book: InventedBook, teaching: BookTeaching): Set<number> {
  const frames = [...teaching.boxes, ...teaching.answers.flatMap((each) => (each.verdict === 'adjust' ? [each.candidate, each.to] : [each.candidate])), ...(teaching.fixes ?? []).map((each) => each.statblock)];
  return new Set(frames.flatMap((frame) => aboutOf(book, frame) ?? []));
}

/** Per truth statblock, the fields a fix of `teaching` sets on it. */
export function fixedOn(book: InventedBook, teaching: BookTeaching): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>();
  for (const fix of teaching.fixes ?? []) {
    const at = aboutOf(book, fix.statblock);
    if (at !== null) out.set(at, new Set([...(out.get(at) ?? []), fix.key]));
  }
  return out;
}

