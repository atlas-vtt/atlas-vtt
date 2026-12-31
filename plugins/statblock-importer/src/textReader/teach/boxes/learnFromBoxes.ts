import type { BookLine, Detection, StatRecord } from '../../../detect/detectTypes';
import { recurringLabels } from '../../../detect/statLines';
import { LABEL_MIN_COUNT } from '../../../rules/thresholds';
import { factsFromDetection, type BookFacts } from '../../profile/bookFacts';
import { matchProfile } from '../../profile/profileMatch';
import { PROFILE_LIMITS } from '../../../profiles/profileLimits';
import type { ReadingProfile } from '../../../profiles/profileTypes';
import type { BoxAnswer, BoxBook, BoxedStatblock, BoxLearning, Candidate } from './boxTypes';
import { kindLines } from './boxKindLine';
import { ledeLooks } from './boxLede';
import { profileOfVariants } from './boxProfile';
import { kindProbe } from './kindProbe';
import { sectionsOf, startsSection, withSections } from './insideSections';
import { boxedRecords, boxFramed, linesInside, shortOf } from './boxedRecords';
import { alikeFrames, framesBetter, goesOn } from './alikeFrames';
import { framesOfBoxes, withOffers } from './boxFrame';
import { FOUND_SCORE, lookAlikes, nameFaces, runsOver } from './lookAlikes';
import { recordStatblock, sameGround, SAME_GROUND, statblockOverlap } from './recordParts';
import { unseenStatblocks } from './unseenStatblocks';

/**
 * The first learner of the box teach flow, the simplest that is honest: each box the user drew is framed
 * to the statblock under it (`framesOfBoxes`), each statblock drawn or confirmed stands once, exactly as
 * framed, and no other is offered on its ground; it is the detected record it mostly covers, the kinds of those records become a profile
 * (`profileOfVariants`, with the description look each kind's records tell, `ledeLooks`, and the kind line the
 * boxes tell, `kindLines`), and every record of a kind that reads as one of them is a candidate, as sure as
 * detection was of it. Detection's other statblock kinds are nearly always statblocks too,
 * so from the first box they join the profile, read by the rules alone, and their records are
 * candidates half as sure; a kind the user said is none is left out, as is a record, and so is a kind the layout
 * that knows the Book passes over, until the user boxes or confirms a statblock of it. A record
 * detection named by another line than its box's name is read as the box frames it, one named by
 * its box's name with a slot tail after it by the name alone (`boxFramed`).
 * A statblock drawn where no record is becomes a record of its own (`boxedRecords`), and the places that start
 * as it starts are found as records too (`lookAlikes`), offered less sure than detected ones, as
 * are the statblocks whose stat lines nothing found yet (`unseenStatblocks`); all are handed on to
 * be read beside detection's. Next asks about a kind nobody taught, found or answered
 * (`kindProbe`); then about a look of unseen statblocks nobody confirmed or answered; once none is
 * left, a detected record that runs on over another statblock (`runsOver`), whose frame is wrong
 * until the user answers it; then the least sure candidate nobody confirmed. It has settled once no
 * kind or look is left to ask about and either nothing else is or the last answer (with none, the
 * last box) changed nothing found. Pure and deterministic.
 */

/** A drawn statblock is the record that shares at least this much of their ground. */
const SEED_OVERLAP = 0.25;
/** A frame that prints this much of what the boxed one does is offered whatever the user said of others. */
const TOLD = 0.8;
/** Detection's record is what the user boxed when the two share this much of their ground, or when it goes on with it where the box stopped short. */
const AGREES = 0.7;
/** A kind that reads as no taught one is offered this much less sure than detection is of its records. */
const FAR_CERTAINTY = 0.5;
/** A statblock nobody saw in a look nobody confirmed or answered is offered half as sure as a look-alike; in a known look, as sure. */
const UNSEEN_SCORE = 0.25;
const UNSEEN_REASONS = ['Its stat line holds the labels of the statblocks the user confirmed.'];

interface Found {
  readonly profile: ReadingProfile;
  readonly candidates: readonly Candidate[];
  readonly records: readonly StatRecord[];
  readonly next: Candidate | null;
  /** A kind is left that nobody taught, found or answered. */
  readonly unasked: boolean;
}

/** The statblocks the user boxed or confirmed, each once: one boxed or confirmed again, whole or in part, is as last framed. */
function confirmedOf(boxes: readonly BoxedStatblock[], answers: readonly BoxAnswer[]): BoxedStatblock[] {
  const all = [...boxes, ...answers.flatMap((answer) => (answer.verdict === 'yes' ? [answer.candidate] : answer.verdict === 'adjust' ? [answer.to] : []))];
  return all.reduce<BoxedStatblock[]>((kept, statblock) => {
    const twin = kept.findIndex((each) => sameGround(each, statblock));
    return twin < 0 ? [...kept, statblock] : kept.map((each, at) => (at === twin ? statblock : each));
  }, []);
}

/** The record (by its index among `records`, as boxed) a statblock is: the one it shares the most ground with, at least `SEED_OVERLAP`. */
export function bestRecord(statblock: BoxedStatblock, records: readonly BoxedStatblock[]): number | null {
  let best: number | null = null;
  let most = 0;
  for (const [index, record] of records.entries()) {
    const overlap = statblockOverlap(statblock, record);
    if (overlap >= SEED_OVERLAP && overlap > most) {
      best = index;
      most = overlap;
    }
  }
  return best;
}

function leastSure(candidates: readonly Candidate[]): Candidate | null {
  return candidates.reduce<Candidate | null>((least, candidate) => (!least || candidate.certainty < least.certainty ? candidate : least), null);
}

export function bookOrder(a: BoxedStatblock, b: BoxedStatblock): number {
  const one = a.parts[0];
  const other = b.parts[0];
  if (!one || !other) return a.parts.length - b.parts.length;
  return one.page - other.page || one.rect[1] - other.rect[1] || one.rect[0] - other.rect[0];
}

/** The kinds of `records` none of `kinds` names, most records first, at most `room` of them. */
function otherKinds(records: readonly StatRecord[], kinds: ReadonlySet<string>, room: number): Set<string> {
  const counts = new Map<string, number>();
  for (const record of records) if (!kinds.has(record.variant)) counts.set(record.variant, (counts.get(record.variant) ?? 0) + 1);
  return new Set([...counts].sort((a, b) => b[1] - a[1]).slice(0, Math.max(0, room)).map(([variant]) => variant));
}

/** The kinds `profile` reads, but those in `passed`. */
function readKinds(profile: ReadingProfile, book: BoxBook, passed: ReadonlySet<string>): Set<string> {
  const match = matchProfile(profile, book.facts);
  return new Set(match.matched ? match.variants.flatMap((pair) => (passed.has(pair.variant) ? [] : [pair.variant])) : []);
}

function find(book: BoxBook, drawnBoxes: readonly BoxedStatblock[], answers: readonly BoxAnswer[]): Found {
  const boxes = framesOfBoxes(book, drawnBoxes);
  const { records } = book.detection;
  const shapes = records.map((record) => recordStatblock(book.lines, record));
  const confirmed = confirmedOf(boxes, answers);
  const rejected = answers.flatMap((answer) => (answer.verdict === 'no' ? [answer.candidate] : []));
  const seeds = new Map<number, BoxedStatblock>();
  const alone: BoxedStatblock[] = [];
  // A second statblock on one record is another one the record runs over.
  // What the boxes teach of their kinds, and what no look-alike goes on in, is told by the whole statblock; what they hold by the box alone.
  const whole = (statblocks: readonly BoxedStatblock[]): BoxedStatblock[] => statblocks.map(withOffers);
  for (const statblock of confirmed) {
    const seed = bestRecord(withOffers(statblock), shapes);
    if (seed !== null && !seeds.has(seed)) seeds.set(seed, statblock);
    else alone.push(statblock);
  }
  const boxed = [...seeds.keys()].flatMap((index) => records[index] ?? []);
  const taught = new Set(boxed.map((record) => record.variant));
  const passed = new Set([...book.passed].filter((kind) => !taught.has(kind)));
  const lines = kindLines(book, boxed);
  const close = readKinds(profileOfVariants(book.facts, taught, book.ledes, lines), book, passed);
  const kindOf = (answer: BoxAnswer): string[] => {
    const record = records[bestRecord(answer.candidate, shapes) ?? -1];
    return record ? [record.variant] : [];
  };
  const answered = answers.flatMap(kindOf);
  const refused = answers.flatMap((answer) => (answer.verdict === 'no' ? kindOf(answer) : []));
  const far = taught.size ? otherKinds(records, new Set([...taught, ...close, ...refused, ...passed]), PROFILE_LIMITS.variants - taught.size) : new Set<string>();
  const profile = profileOfVariants(book.facts, new Set([...taught, ...far]), book.ledes, lines);
  const read = readKinds(profile, book, passed);
  const certaintyOf = (record: StatRecord): number => record.detection.score * (close.has(record.variant) ? 1 : FAR_CERTAINTY);
  const probe = kindProbe(records, new Set([...taught, ...close, ...answered, ...passed]));
  const drawn = boxedRecords(book.lines, book.labels, book.detection, alone).flatMap((record) => record ?? []);
  const kinds = boxedRecords(book.lines, book.labels, book.detection, whole(alone)).flatMap((record) => record ?? []);
  const sections = sectionsOf(book, [...records, ...book.detection.others], whole(confirmed));
  const found = lookAlikes(book, kinds, rejected, sections);
  const claimed = new Set([...drawn, ...found].flatMap((record) => [...record.nameLines, ...record.lines]));
  const boxedLines = new Set(confirmed.flatMap((statblock) => linesInside(book.lines, statblock).map((line) => line.index)));
  const framed = withSections(book.lines, records, [...records, ...book.detection.others], sections, (index) => claimed.has(index)).map((record, index) => (seeds.has(index) ? record : shortOf(book.lines, record, boxedLines)));
  const over = (statblock: BoxedStatblock): boolean => confirmed.some((own) => sameGround(own, statblock));
  const within = new Set([...claimed, ...framed.flatMap((record) => (startsSection(book.lines, record, sections) ? [] : record.lines))]);
  const offered = new Map<number, Candidate>();
  framed.forEach((record, index) => {
    const own = seeds.get(index);
    const shape = recordStatblock(book.lines, record);
    if (own) offered.set(index, { ...own, certainty: 1 });
    else if (within.has(record.nameLines[0] ?? -1) || over(shape)) return;
    else if (index === probe || (read.has(record.variant) && !rejected.some((no) => statblockOverlap(no, shape) >= SAME_GROUND))) offered.set(index, { ...shape, certainty: certaintyOf(record) });
  });
  const reframed = [...seeds].flatMap(([index, statblock]) => {
    const record = framed[index];
    return (record && (boxFramed(book.lines, book.labels, record, statblock) ?? (record === records[index] ? null : record))) ?? [];
  });
  const extended = framed.filter((record, index) => record !== records[index] && !seeds.has(index));
  const alike = found.map((record) => ({ ...recordStatblock(book.lines, record), certainty: record.detection.score })).filter((candidate) => !over(candidate));
  // Where detection framed what the user boxed as they did, it frames that kind right and finds it wherever it stands.
  const agreed = [...seeds].filter(([index, own]) => {
    const shape = shapes[index];
    const all = withOffers(own);
    return shape !== undefined && (statblockOverlap(all, shape) >= AGREES || (sameGround(all, shape) && goesOn(book, all, shape)));
  });
  const kindsAgreed = agreed.map(([index]) => records[index]?.variant);
  const sure = new Set(kindsAgreed.filter((variant) => 2 * kindsAgreed.filter((kind) => kind === variant).length >= boxed.filter((record) => record.variant === variant).length));
  const known = new Set([...seeds].flatMap(([index, own]) => (sure.has(records[index]?.variant) ? [own] : [])));
  const passedOver = new Set(records.flatMap((record) => (passed.has(record.variant) ? record.nameLines : [])));
  const places = alikeFrames(book, whole(confirmed.filter((own) => !known.has(own))), new Set(whole(confirmed).flatMap((statblock) => linesInside(book.lines, statblock).map((line) => line.index))));
  // A no tells how much of the boxed one's print is not enough: what holds no more is none either.
  const none = Math.min(TOLD, Math.max(0, ...places.flatMap((frame) => (rejected.some((no) => sameGround(no, frame)) ? [frame.score] : []))));
  const made = places.filter((frame) => (none === 0 || frame.score > none) && !passedOver.has(frame.first.index) && !rejected.some((no) => sameGround(no, frame)));
  const framedRight = new Set<BoxedStatblock>([...offered].flatMap(([index, candidate]) => (sure.has(records[index]?.variant) || (sure.size > 0 && close.has(records[index]?.variant ?? '')) ? [candidate] : [])));
  const others = [...[...offered].flatMap(([index, candidate]) => (seeds.has(index) ? [] : [candidate])), ...alike];
  const starts = new Set(made.map((frame) => frame.first));
  const alikeOpenings = made.filter((frame) => !others.some((other) => sameGround(other, frame) && (framedRight.has(other) || !framesBetter(book, frame, other, starts))) && !confirmed.some((own) => sameGround(own, frame)));
  const replaced = new Set<BoxedStatblock>(others.filter((other) => alikeOpenings.some((frame) => sameGround(other, frame))));
  const seen = [...alone.map((statblock) => ({ ...statblock, certainty: 1 })), ...[...offered.values(), ...alike].filter((candidate) => !replaced.has(candidate))];
  const held = new Set([...framed, ...drawn, ...found].flatMap((record) => [...record.nameLines, ...record.lines]));
  const unseen = unseenStatblocks(book, { confirmed: whole(confirmed), answered: answers.map((answer) => answer.candidate), refused: rejected }, seen, held);
  const opened: { readonly statblock: BoxedStatblock; readonly known: boolean; readonly framed?: BoxedStatblock }[] = [...unseen.places.filter((place) => !alikeOpenings.some((frame) => sameGround(frame, place.statblock))), ...alikeOpenings.map((statblock) => ({ statblock, known: true, framed: { parts: statblock.parts } }))];
  const placed = boxedRecords(book.lines, book.labels, book.detection, [...alone, ...opened.map((place) => place.statblock)]).slice(alone.length).map((record, at) => {
    const score = opened[at]?.known ? FOUND_SCORE : UNSEEN_SCORE;
    return record && { ...record, detection: { score, reasons: UNSEEN_REASONS } };
  });
  const unseenCandidates = placed.map((record, at) => {
    const place = opened[at];
    const candidate = record && { ...(place?.framed ?? recordStatblock(book.lines, record)), certainty: record.detection.score };
    return candidate && !over(candidate) ? candidate : null;
  });
  const candidates = [...seen, ...unseenCandidates.flatMap((candidate) => candidate ?? [])].sort(bookOrder);
  const faces = nameFaces(book, kinds);
  const open = candidates.filter((candidate) => candidate.certainty < 1);
  const wide = [...offered].flatMap(([index, candidate]) => {
    const record = framed[index];
    return record && candidate.certainty < 1 && !replaced.has(candidate) && runsOver(book, record, faces) ? [candidate] : [];
  });
  const asked = offered.get(probe ?? -1);
  const next = (asked && candidates.includes(asked) ? asked : null) ?? unseenCandidates[unseen.ask ?? -1] ?? leastSure(wide) ?? leastSure(open);
  return { profile, candidates, records: [...reframed, ...extended, ...drawn, ...found, ...placed.flatMap((record) => record ?? [])], next, unasked: probe !== null || unseen.ask !== null };
}

/** The same statblocks found, however the user redrew their boxes. */
function sameCandidates(a: readonly Candidate[], b: readonly Candidate[]): boolean {
  return a.length === b.length && a.every((candidate, index) => {
    const other = b[index];
    return other !== undefined && statblockOverlap(candidate, other) >= SAME_GROUND;
  });
}

/** An open Book as the learner reads it; `facts` where they were worked out already. */
export function boxBookOf(lines: readonly BookLine[], detection: Detection, facts: BookFacts = factsFromDetection(lines, detection)): BoxBook {
  return { lines, detection, facts, ledes: ledeLooks(lines, detection), labels: recurringLabels(lines, LABEL_MIN_COUNT).labels, passed: new Set() };
}

export function learnFromBoxes(book: BoxBook, boxes: readonly BoxedStatblock[], answers: readonly BoxAnswer[]): BoxLearning {
  const found = find(book, boxes, answers);
  const before = answers.length ? find(book, boxes, answers.slice(0, -1)) : boxes.length > 1 ? find(book, boxes.slice(0, -1), answers) : null;
  const { unasked, records, ...learning } = found;
  return { ...learning, ...(records.length > 0 ? { records } : {}), settled: !unasked && (found.next === null || (before !== null && sameCandidates(before.candidates, found.candidates))) };
}
