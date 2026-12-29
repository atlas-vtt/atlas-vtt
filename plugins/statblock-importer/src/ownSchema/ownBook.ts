import type { Glyph, GlyphsOf } from '../bookSchema/frameWords';
import type { FrameCorrection } from '../bookSchema/schemaTypes';
import type { LayoutRead } from '../textReader/readLayout';
import type { TextTeaching } from '../textReader/teach/teachBook';
import type { TeachingBook } from '../textReader/teach/teachingBook';
import { linesInside } from '../textReader/teach/boxes/boxedRecords';
import { plainDoubt } from '../scanJob/doubtKind';
import type { BoxAnswer, BoxedStatblock, Candidate } from '../textReader/teach/boxes/boxTypes';
import { bestRecord, learnFromBoxes } from '../textReader/teach/boxes/learnFromBoxes';
import { recordStatblock, statblockOverlap } from '../textReader/teach/boxes/recordParts';
import { sameParts, startsIn } from '../scanJob/book/ground';
import type { ReadStatblock } from '../scanJob/scanJobTypes';
import { withHeldBoxes, type HeldStatblock } from '../textReader/teach/heldStatblocks';
import type { BookCorrection } from './bookCorrection';
import type { OwnReading } from './bookSchemaRecord';
import { readBySchema } from './readBySchema';

/**
 * A Book no profile knows, read by what it prints: first where detection finds its statblocks, then in every frame the
 * user's boxes and answers lead to, through what they said of its words. The vault's templates have no part in it.
 */

/** Two frames that share this much of their ground are one statblock's. */
const SAME = 0.5;

const letters = new WeakMap<TeachingBook, Map<number, readonly (readonly Glyph[] | null)[]>>();

/** Where the letters of the Book's pages stand, each page read once for all steps. */
function glyphsOf(book: TeachingBook): GlyphsOf {
  const pages = letters.get(book) ?? new Map<number, readonly (readonly Glyph[] | null)[]>();
  letters.set(book, pages);
  const tenth = (value: number): number => Math.round(value * 10) / 10;
  return (page, span) => {
    let own = pages.get(page);
    if (!own) {
      own = (book.laidOut.glyphs(page)?.spans ?? []).map(({ glyphs }) => glyphs?.map((glyph): Glyph => [glyph.text, tenth(glyph.box[0]), tenth(glyph.box[2])]) ?? null);
      pages.set(page, own);
    }
    return own[span] ?? null;
  };
}

/** The frames of the statblocks detection finds by itself. */
function foundFrames({ laidOut: { lines, detection } }: TeachingBook): BoxedStatblock[] {
  const kinds = new Set(detection.variants.filter((variant) => variant.statblock).map((variant) => variant.id));
  return detection.records.filter((record) => kinds.has(record.variant)).map((record) => recordStatblock(lines, record));
}

function readFrames(book: TeachingBook, frames: readonly BoxedStatblock[], own: OwnReading, corrections: readonly FrameCorrection[] = []): LayoutRead {
  const { schema, statblocks } = readBySchema(book.laidOut.lines, frames, glyphsOf(book), own, corrections);
  return { template: null, statblocks: [...statblocks], schema };
}

/** The Book's first reading, of no statblock where detection finds none; `null` where the scan reader is to look at its pictured pages. */
export function readOwnBook(book: TeachingBook, own: OwnReading): LayoutRead | null {
  const frames = foundFrames(book);
  return frames.length > 0 || !own.pictured ? readFrames(book, frames, own) : null;
}

export interface OwnTeaching {
  readonly boxes: readonly BoxedStatblock[];
  readonly answers: readonly BoxAnswer[];
  readonly corrections?: readonly BookCorrection[];
  readonly held?: readonly HeldStatblock[];
}

/** Lines of text a box holds beside the one statblock read in it, from which on the user is told: fewer are a neighbour's head or foot. */
const LEFT_OUT = 3;

/** The box the statblock `at` was read in holds more than that statblock, and nothing else was read in it. */
function leftOut(book: TeachingBook, candidates: readonly Candidate[], at: number, boxes: readonly BoxedStatblock[]): boolean {
  const candidate = candidates[at];
  const drawn = candidate?.box === undefined ? undefined : boxes[candidate.box];
  if (!candidate || !drawn || candidates.filter(({ box }) => box === candidate.box).length > 1) return false;
  const read = new Set(linesInside(book.laidOut.lines, candidate));
  return linesInside(book.laidOut.lines, drawn).filter((line) => !read.has(line) && /[\p{L}\p{N}]/u.test(line.text)).length >= LEFT_OUT;
}

/**
 * One step of teaching. While the boxes taught no kind of statblock, what detection found stays beside them, but on
 * ground a box covers or the user said holds none. A statblock the user worked on that no box is read as (`held`) is
 * read in the frame it has, and nothing else that starts there.
 */
export function teachOwnBook(book: TeachingBook, teaching: OwnTeaching, own: OwnReading): TextTeaching {
  const { profile, records: _records, ...learning } = book.boxLearning(learnFromBoxes, teaching.boxes, teaching.answers, new Set());
  const found = profile.variants.length > 0 ? [] : foundFrames(book);
  const covered = new Set(learning.candidates.map((candidate) => bestRecord(candidate, found)));
  const refused = teaching.answers.flatMap((answer) => (answer.verdict === 'no' ? [answer.candidate] : []));
  const kept = found.filter((frame, at) => !covered.has(at) && !refused.some((no) => statblockOverlap(no, frame) >= SAME));
  const read = learning.candidates.flatMap(({ box }) => (box === undefined ? [] : teaching.boxes[box] ?? []));
  const held = (teaching.held ?? []).filter(({ frame }) => !read.some((box) => sameParts(box, frame)));
  const isFree = (frame: BoxedStatblock): boolean => !held.some((own) => own.frame.parts[0] && frame.parts[0] && startsIn({ ...frame.parts[0], name: null }, own.frame));
  const candidates = learning.candidates.filter((candidate) => candidate.box !== undefined || isFree(candidate));
  const frames = [...candidates, ...held.map(({ frame }) => frame), ...kept.filter(isFree)].map(({ parts }): BoxedStatblock => ({ parts }));
  const corrections = (teaching.corrections ?? []).flatMap(({ statblock, correction }): FrameCorrection[] => {
    const shares = frames.map((frame) => statblockOverlap(statblock, frame));
    const frame = shares.indexOf(Math.max(...shares));
    return (shares[frame] ?? 0) >= SAME ? [{ frame, correction }] : [];
  });
  const made = readFrames(book, frames, own, corrections);
  const named = made.statblocks.map((statblock, at): ReadStatblock => {
    const of = held[at - candidates.length]?.id;
    const leaves = leftOut(book, candidates, at, teaching.boxes) && !statblock.doubts.some((doubt) => doubt.kind === 'box-of-two');
    return { ...statblock, ...(of === undefined ? {} : { of }), ...(leaves ? { doubts: [plainDoubt('box-of-two'), ...statblock.doubts] } : {}) };
  });
  return { learning, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { ...made, statblocks: withHeldBoxes(named, candidates, teaching.boxes, teaching.held ?? []) } };
}
