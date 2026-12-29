import type { BoxAnswer, BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import { withCorrectionIn, type BookCorrection } from '../ownSchema/bookCorrection';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import type { Pin } from '../scanJob/book/teachMerge';
import { framedBy, sameParts, sameStatblock, startsIn } from '../scanJob/book/ground';
import { newId } from '../scanJob/book/ownWork';
import type { BookDraft } from '../scanJob/book/bookDraft';

/**
 * What a user taught a Book no profile knows: the statblocks they boxed, their answers to what the
 * importer asked and the values they fixed, in the order given. It is all that is kept of a teaching:
 * the taught profile and what it reads are worked out from it and the Book's lines every time. Every
 * change gives the same record however often it is made: a statblock framed anew has its last frame alone, a candidate
 * answered again keeps only the last answer, and a field of a statblock fixed again only the last fix.
 * Pure.
 */

export interface BookTeaching {
  readonly version: 1;
  readonly boxes: readonly BoxedStatblock[];
  readonly answers: readonly BoxAnswer[];
  /** Absent in a record kept before values could be fixed: none were. */
  readonly fixes?: readonly FieldFix[];
  /** What the user said of words on the page of a Book read by its own print, which is not taught by fixes; absent where nothing. */
  readonly corrections?: readonly BookCorrection[];
}

/** What a step reads a Book through: what it was taught, and the statblocks of the draft it keeps in the frames they have, but for those boxed. */
export interface TeachingStep extends BookTeaching {
  readonly held?: readonly BoxedStatblock[];
  /** What had been said when the draft was read last: those statblocks are told what the words said since change (`ReadStatblock.before`). */
  readonly through?: readonly BookCorrection[];
}

export const NO_TEACHING: BookTeaching = { version: 1, boxes: [], answers: [] };

/** A fix in a teaching's file this version cannot read (one a later version wrote), and its place among the fixes. */
export interface UnreadFix {
  readonly at: number;
  readonly fix: unknown;
}

/** A teaching as the plugin's files keep it: the record alone in its book's file, named by the PDF's hash, with the fixes this version could not read kept to be written back. */
export interface KeptTeaching {
  readonly sha256: string;
  readonly teaching: BookTeaching;
  readonly unread?: readonly UnreadFix[];
}

/** The frame an answer says is a statblock; `null` for one that says it is none. */
function confirmedBy(answer: BoxAnswer): BoxedStatblock | null {
  return answer.verdict === 'yes' ? answer.candidate : answer.verdict === 'adjust' ? answer.to : null;
}

/**
 * The record with a statblock the user framed as `to`: in place of its earlier frame `was` (`null` for one boxed for the
 * first time) wherever the record names it, in its boxes, the answers that confirmed it and the fixes made on it. An
 * answer about another frame on that ground, a "no" too, was about what the user has now framed otherwise, and goes.
 */
export function withFrame(teaching: BookTeaching, was: BoxedStatblock | null, to: BoxedStatblock): BookTeaching {
  const earlier = (each: BoxedStatblock): boolean => sameStatblock(each, to) || (was !== null && sameStatblock(each, was));
  const at = teaching.boxes.findIndex(earlier);
  const boxes = teaching.boxes.flatMap((each, index) => (index === at ? [to] : earlier(each) ? [] : [each]));
  const answers = teaching.answers.filter((answer) => {
    const about = confirmedBy(answer) ?? answer.candidate;
    return !earlier(about) && !startsIn(about, to) && !startsIn(to, about);
  });
  const onIt = <T extends { readonly statblock: BoxedStatblock }>(each: T): T => (earlier(each.statblock) ? { ...each, statblock: to } : each);
  return { ...teaching, boxes: at < 0 ? [...boxes, to] : boxes, answers, ...(teaching.fixes ? { fixes: teaching.fixes.map(onIt) } : {}), ...(teaching.corrections ? { corrections: teaching.corrections.map(onIt) } : {}) };
}

/** The record without the statblock framed as `was`: its boxes and the answers that confirmed it; what its fixes taught of the others stays. */
export function withoutFrame(teaching: BookTeaching, was: BoxedStatblock): BookTeaching {
  const boxes = teaching.boxes.filter((each) => !sameStatblock(each, was));
  const answers = teaching.answers.filter((answer) => {
    const confirmed = confirmedBy(answer);
    return confirmed === null || !sameStatblock(confirmed, was);
  });
  const same = boxes.length === teaching.boxes.length && answers.length === teaching.answers.length;
  return same ? teaching : { ...teaching, boxes, answers };
}

/**
 * A record kept before its frames named their statblocks, with the ids of the draft's: the one a frame is about, and for
 * a box about none of them an id of its own.
 */
export function withIds(teaching: BookTeaching, draft: BookDraft): BookTeaching {
  const known = (frame: BoxedStatblock): BoxedStatblock => {
    const about = framedBy(draft.statblocks, frame);
    return about ? { id: about.id, ...frame } : frame;
  };
  const onIt = <T extends { readonly statblock: BoxedStatblock }>(each: T): T => ({ ...each, statblock: known(each.statblock) });
  return {
    ...teaching,
    boxes: teaching.boxes.map((box) => ({ id: newId(draft, box), ...known(box) })),
    ...(teaching.fixes ? { fixes: teaching.fixes.map(onIt) } : {}),
    ...(teaching.corrections ? { corrections: teaching.corrections.map(onIt) } : {}),
  };
}

/** The correction kept in place of an earlier one it takes back (`withCorrectionIn`), and last. */
export function withCorrection(teaching: BookTeaching, correction: BookCorrection): BookTeaching {
  return { ...teaching, corrections: withCorrectionIn(teaching.corrections ?? [], correction) };
}

/** The record without `correction`: it is taken back. */
export function withoutCorrection(teaching: BookTeaching, correction: BookCorrection): BookTeaching {
  const corrections = (teaching.corrections ?? []).filter((each) => each !== correction);
  return corrections.length === (teaching.corrections?.length ?? 0) ? teaching : { ...teaching, corrections };
}

/** The answer kept in place of any earlier one about the same candidate. */
export function withAnswer(teaching: BookTeaching, answer: BoxAnswer): BookTeaching {
  return { ...teaching, answers: [...teaching.answers.filter((each) => !sameParts(each.candidate, answer.candidate)), answer] };
}

/**
 * The fix kept in place of any earlier one of the same field of the same statblock, and last. A
 * confirmation of a value an earlier fix set changes nothing: that fix already holds the value, and may
 * hold a rule for the whole kind that the confirmation would take away.
 */
export function withFix(teaching: BookTeaching, fix: FieldFix): BookTeaching {
  const fixes = teaching.fixes ?? [];
  const same = (each: FieldFix): boolean => each.key === fix.key && sameStatblock(each.statblock, fix.statblock);
  if (fix.value.kind === 'right' && fixes.some((each) => same(each) && each.value.kind !== 'right')) return teaching;
  return { ...teaching, fixes: [...fixes.filter((each) => !same(each)), fix] };
}

/** Every fix of `fixes` kept as `withFix` keeps one: the statblock confirmed whole in one change. */
export function withFixes(teaching: BookTeaching, fixes: readonly FieldFix[]): BookTeaching {
  return fixes.reduce(withFix, teaching);
}

/** The record without the fixes `drop` names: a fix taken back. */
export function withoutFixes(teaching: BookTeaching, drop: (fix: FieldFix) => boolean): BookTeaching {
  const fixes = teaching.fixes ?? [];
  const kept = fixes.filter((fix) => !drop(fix));
  return kept.length === fixes.length ? teaching : { ...teaching, fixes: kept };
}

/** Nothing is taught: no box, no answer, no fix, no correction. */
export function nothingTaught(teaching: BookTeaching): boolean {
  return teaching.boxes.length + teaching.answers.length + (teaching.fixes?.length ?? 0) + (teaching.corrections?.length ?? 0) === 0;
}

/** The values the user confirmed, which a new reading keeps as they are. */
export function pinsOf(teaching: BookTeaching): Pin[] {
  return (teaching.fixes ?? []).flatMap((fix) => (fix.value.kind === 'right' ? [{ statblock: fix.statblock, key: fix.key }] : []));
}

/** The fix of a change whose result the next step tells: its last that sets a value; `null` where it only confirms. */
export function toldOf(fixes: readonly FieldFix[]): FieldFix | null {
  return fixes.findLast((fix) => fix.value.kind !== 'right') ?? null;
}
