import type { BoxAnswer, BoxedStatblock, BoxPart } from '../textReader/teach/boxes/boxTypes';
import type { FieldFix } from '../textReader/teach/fixes/fixTypes';
import type { Pin } from '../scanJob/book/teachMerge';

/**
 * What a user taught a Book no profile knows: the statblocks they boxed, their answers to what the
 * importer asked and the values they fixed, in the order given. It is all that is kept of a teaching:
 * the taught profile and what it reads are worked out from it and the Book's lines every time. Every
 * change gives the same record however often it is made: a box drawn again adds nothing, a candidate
 * answered again keeps only the last answer, and a field of a statblock fixed again only the last fix.
 * Pure.
 */

export interface BookTeaching {
  readonly version: 1;
  readonly boxes: readonly BoxedStatblock[];
  readonly answers: readonly BoxAnswer[];
  /** Absent in a record kept before values could be fixed: none were. */
  readonly fixes?: readonly FieldFix[];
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

/** The statblock a further box is a part of: a box drawn, or the boxes an answer said a candidate is. */
export type Growing = { readonly kind: 'box' | 'answer'; readonly index: number };

/** The record after a change, and the statblock that change drew, which a part drawn next goes on. */
export interface Taught {
  readonly teaching: BookTeaching;
  readonly growing: Growing | null;
}

function samePart(a: BoxPart, b: BoxPart): boolean {
  return a.page === b.page && a.rect.every((side, at) => b.rect[at] === side);
}

export function sameStatblock(a: BoxedStatblock, b: BoxedStatblock): boolean {
  return a.parts.length === b.parts.length && a.parts.every((part, at) => {
    const other = b.parts[at];
    return other !== undefined && samePart(part, other);
  });
}

export function withBox(teaching: BookTeaching, part: BoxPart): Taught {
  const box: BoxedStatblock = { parts: [part] };
  const known = teaching.boxes.findIndex((each) => sameStatblock(each, box));
  if (known >= 0) return { teaching, growing: { kind: 'box', index: known } };
  return { teaching: { ...teaching, boxes: [...teaching.boxes, box] }, growing: { kind: 'box', index: teaching.boxes.length } };
}

/**
 * The record without the box at `index`: the box taken back. `framed` are the statblocks it gave
 * (the candidates that name it by their `box`), whose fixes go with it; the statblocks found through it go of
 * themselves, as every step is worked out from the record anew.
 */
export function withoutBox(teaching: BookTeaching, index: number, framed: readonly BoxedStatblock[]): BookTeaching {
  if (!teaching.boxes[index]) return teaching;
  const boxes = teaching.boxes.filter((_, at) => at !== index);
  return withoutFixes({ ...teaching, boxes }, (fix) => framed.some((statblock) => sameStatblock(statblock, fix.statblock)));
}

/** The answer kept in place of any earlier one about the same candidate. */
export function withAnswer(teaching: BookTeaching, answer: BoxAnswer): Taught {
  const kept = teaching.answers.filter((each) => !sameStatblock(each.candidate, answer.candidate));
  return { teaching: { ...teaching, answers: [...kept, answer] }, growing: answer.verdict === 'adjust' ? { kind: 'answer', index: kept.length } : null };
}

function grown(statblock: BoxedStatblock, part: BoxPart): BoxedStatblock {
  return statblock.parts.some((each) => samePart(each, part)) ? statblock : { parts: [...statblock.parts, part] };
}

/** `part` added to the statblock `growing` names; a new box where it names none the record holds. */
export function withPart(teaching: BookTeaching, growing: Growing | null, part: BoxPart): Taught {
  const box = growing?.kind === 'box' ? teaching.boxes[growing.index] : undefined;
  if (growing && box) return { teaching: { ...teaching, boxes: teaching.boxes.map((each, at) => (at === growing.index ? grown(box, part) : each)) }, growing };
  const answer = growing?.kind === 'answer' ? teaching.answers[growing.index] : undefined;
  if (growing && answer?.verdict === 'adjust') return { teaching: { ...teaching, answers: teaching.answers.map((each, at) => (at === growing.index ? { ...answer, to: grown(answer.to, part) } : each)) }, growing };
  return withBox(teaching, part);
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

/**
 * `part` added to `statblock`, which a fix found outside it: to its box or the boxes an answer gave it where the record
 * holds them, else as a box of its own with its parts and `part`, which the learner reads in place of the statblock found.
 */
export function withPartOf(teaching: BookTeaching, statblock: BoxedStatblock, part: BoxPart): { readonly teaching: BookTeaching; readonly statblock: BoxedStatblock } {
  const box = teaching.boxes.findIndex((each) => sameStatblock(each, statblock));
  if (box >= 0) return { ...withPart(teaching, { kind: 'box', index: box }, part), statblock: grown(statblock, part) };
  const answer = teaching.answers.findIndex((each) => each.verdict === 'adjust' && sameStatblock(each.to, statblock));
  if (answer >= 0) return { ...withPart(teaching, { kind: 'answer', index: answer }, part), statblock: grown(statblock, part) };
  const whole = grown(statblock, part);
  return { teaching: { ...teaching, boxes: [...teaching.boxes, whole] }, statblock: whole };
}

/** The statblock a part drawn next goes on: the box `growing` names, or the boxes an adjusting answer gave. */
export function drawnLast(teaching: BookTeaching, growing: Growing | null): BoxedStatblock | null {
  if (growing?.kind === 'box') return teaching.boxes[growing.index] ?? null;
  const answer = growing ? teaching.answers[growing.index] : undefined;
  return answer?.verdict === 'adjust' ? answer.to : null;
}

/** Nothing is taught: no box, no answer, no fix. */
export function nothingTaught(teaching: BookTeaching): boolean {
  return teaching.boxes.length + teaching.answers.length + (teaching.fixes?.length ?? 0) === 0;
}

/** The values the user confirmed, which a new reading keeps as they are. */
export function pinsOf(teaching: BookTeaching): Pin[] {
  return (teaching.fixes ?? []).flatMap((fix) => (fix.value.kind === 'right' ? [{ statblock: fix.statblock, key: fix.key }] : []));
}

/** The fix of a change whose result the next step tells: its last that sets a value; `null` where it only confirms. */
export function toldOf(fixes: readonly FieldFix[]): FieldFix | null {
  return fixes.findLast((fix) => fix.value.kind !== 'right') ?? null;
}
