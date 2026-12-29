import { schemaReader } from '../bookSchema/bookSchema';
import type { Glyph, GlyphsOf } from '../bookSchema/frameWords';
import { isAlone } from '../bookSchema/corrections/stretchedBlocks';
import type { FrameCorrection, PrintedPlace } from '../bookSchema/schemaTypes';
import { containsPoint, rectCentre } from '../geometry/rect';
import type { LayoutRead } from '../textReader/readLayout';
import type { TextTeaching } from '../textReader/teach/teachBook';
import type { TeachingBook } from '../textReader/teach/teachingBook';
import { linesInside } from '../textReader/teach/boxes/boxedRecords';
import { plainDoubt } from '../scanJob/doubtKind';
import type { BoxAnswer, BoxedStatblock, Candidate } from '../textReader/teach/boxes/boxTypes';
import { bestRecord, bookOrder, learnFromBoxes } from '../textReader/teach/boxes/learnFromBoxes';
import { recordStatblock } from '../textReader/teach/boxes/recordParts';
import { isOne } from '../scanJob/book/ground';
import type { ReadStatblock } from '../scanJob/scanJobTypes';
import { boxedId, withHeldBoxes } from '../textReader/teach/heldStatblocks';
import { saidAlike, type BookCorrection } from './bookCorrection';
import type { OwnReading } from './bookSchemaRecord';
import { isCutShort } from './cutShort';
import { readBySchema } from './readBySchema';
import { holdsTwoNames } from './twoNames';
import { withWholeLines } from './wholeLines';

/**
 * A Book no profile knows, read by what it prints: first where detection finds its statblocks, then in every frame the
 * user's boxes and answers lead to, through what they said of its words. The vault's templates have no part in it.
 */

const letters = new WeakMap<TeachingBook, Map<number, readonly (readonly Glyph[] | null)[]>>();

/** Where the letters of the Book's pages stand, each page read once for all steps. */
function glyphsOf(book: TeachingBook): GlyphsOf {
  const pages = letters.get(book) ?? new Map<number, readonly (readonly Glyph[] | null)[]>();
  letters.set(book, pages);
  const tenth = (value: number): number => Math.round(value * 10) / 10;
  return (page, span) => {
    let own = pages.get(page);
    if (!own) {
      own = (book.laidOut.glyphs(page)?.spans ?? []).map(({ glyphs }) => glyphs?.map((glyph): Glyph => (glyph.unsure ? [glyph.text, tenth(glyph.box[0]), tenth(glyph.box[2]), true] : [glyph.text, tenth(glyph.box[0]), tenth(glyph.box[2])])) ?? null);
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

const cuts = new WeakMap<TeachingBook, { readonly frames: string; readonly read: ReturnType<typeof schemaReader> }>();

/** The Book cut in these frames, kept for the last ones: a word said of it changes no frame. */
function cutOf(book: TeachingBook, frames: readonly BoxedStatblock[]): ReturnType<typeof schemaReader> {
  const [key, kept] = [JSON.stringify(frames.map(({ parts, exact }) => [parts, exact])), cuts.get(book)];
  if (kept?.frames === key) return kept.read;
  const read = schemaReader(book.laidOut.lines, frames, glyphsOf(book), (page) => book.laidOut.drawn?.(page) ?? []);
  cuts.set(book, { frames: key, read });
  return read;
}

function readFrames(book: TeachingBook, frames: readonly BoxedStatblock[], own: OwnReading, corrections: readonly FrameCorrection[] = []): LayoutRead {
  const { schema, statblocks } = readBySchema(book.laidOut.lines, frames, glyphsOf(book), own, corrections, cutOf(book, frames));
  const short = (frame: BoxedStatblock): boolean => !frame.exact && isCutShort(book.boxes, frame, frames.filter((other) => other !== frame));
  return { template: null, statblocks: statblocks.map((statblock, at) => (frames[at] && short(frames[at]) ? { ...statblock, doubts: [plainDoubt('box-short'), ...statblock.doubts] } : statblock)), schema };
}

/** The Book's first reading, of no statblock where detection finds none; `null` for a scanned Book then, whose reading is the scan reader's. */
export function readOwnBook(book: TeachingBook, own: OwnReading): LayoutRead | null {
  const frames = foundFrames(book);
  return frames.length > 0 || !own.pictured ? readFrames(book, frames, own) : null;
}

export interface OwnTeaching {
  readonly boxes: readonly BoxedStatblock[];
  readonly answers: readonly BoxAnswer[];
  readonly corrections?: readonly BookCorrection[];
  readonly held?: readonly BoxedStatblock[];
  readonly through?: readonly BookCorrection[];
}

/** Lines of text a box holds beside the one statblock read in it, from which on the user is told: fewer are a neighbour's head or foot. */
const LEFT_OUT = 3;

/** The box `drawn` a statblock alone was read in, as `candidate`, holds more than that statblock. */
function leftOut(book: TeachingBook, candidate: Candidate, drawn: BoxedStatblock): boolean {
  const read = new Set(linesInside(book.laidOut.lines, candidate));
  return linesInside(book.laidOut.lines, drawn).filter((line) => !read.has(line) && /[\p{L}\p{N}]/u.test(line.text)).length >= LEFT_OUT;
}

const holds = ({ parts }: BoxedStatblock, { page, rects }: PrintedPlace): boolean => parts.some((part) => part.page === page && rects.some((rect) => containsPoint(part.rect, ...rectCentre(rect))));

/** Each correction on the frame its words stand in: that of the statblock it was said of, or where that is framed otherwise now or gone, the one that holds them, but for what is said of that statblock alone. */
function placed(corrections: readonly BookCorrection[], frames: readonly BoxedStatblock[]): FrameCorrection[] {
  return corrections.flatMap(({ statblock, correction }) => {
    const { at } = correction;
    const own = frames.findIndex(({ id }) => id !== undefined && id === statblock.id);
    if (!at) return [{ frame: Math.max(0, own), correction }];
    const alone = isAlone(correction.kind) && statblock.id !== undefined;
    const frame = frames[own] && holds(frames[own], at) ? own : alone ? -1 : frames.findIndex((each) => holds(each, at));
    return frame < 0 ? [] : [{ frame, correction }];
  });
}

/** The Book read in `frames` through `corrections`, and what each frame holds. */
function readThrough(book: TeachingBook, frames: readonly BoxedStatblock[], corrections: readonly BookCorrection[], own: OwnReading): { readonly schema: LayoutRead['schema']; readonly statblocks: ReadonlyMap<BoxedStatblock, ReadStatblock> } {
  // What was said of a statblock that is gone is still said of the others: it is read for them, and not shown.
  const spoken = corrections.reduce((all, { statblock, correction: { kind, at } }) => (at && !isAlone(kind) && holds(statblock, at) && !all.some((frame) => holds(frame, at)) ? [...all, { parts: statblock.parts }] : all), frames);
  // Whichever of them the user worked on, the same frames are read in one order, and so alike.
  const sorted = [...spoken].sort(bookOrder);
  const { schema, statblocks } = readFrames(book, sorted, own, placed(corrections, sorted));
  return { schema, statblocks: new Map(sorted.flatMap((frame, at) => (statblocks[at] ? [[frame, statblocks[at]] as const] : []))) };
}

/**
 * One step of teaching. While the boxes taught no kind of statblock, what detection found stays beside them, but on
 * ground a box covers or the user said holds none. A statblock the user worked on that no box is read as (`held`) is
 * read in the frame it has, in place of what is found of that creature now.
 */
export function teachOwnBook(book: TeachingBook, teaching: OwnTeaching, own: OwnReading): TextTeaching {
  const { profile, records: _records, ...learning } = book.boxLearning(learnFromBoxes, teaching.boxes, teaching.answers, new Set());
  const found = profile.variants.length > 0 ? [] : foundFrames(book);
  const covered = new Set(learning.candidates.map((candidate) => bestRecord(candidate, found)));
  const refused = teaching.answers.flatMap((answer) => (answer.verdict === 'no' ? [answer.candidate] : []));
  const kept = found.filter((frame, at) => !covered.has(at) && !refused.some((no) => isOne(no, frame)));
  const boxed = learning.candidates.map((candidate) => boxedId(candidate, teaching.boxes));
  const known = new Map([...teaching.boxes, ...(teaching.held ?? [])].flatMap((frame) => (frame.id === undefined ? [] : [[frame.id, frame] as const])));
  const held = [...known].flatMap(([id, frame]) => (boxed.includes(id) ? [] : [frame]));
  const isFree = (frame: BoxedStatblock): boolean => !held.some((own) => isOne(own, frame));
  const candidates = learning.candidates.filter((candidate, at) => boxed[at] !== undefined || isFree(candidate));
  // A box is fitted to its statblock once, whatever is taught after: from then on that one is read in the frame it has.
  const others = (own: Candidate): BoxedStatblock[] => [...candidates.filter((candidate) => candidate !== own), ...held, ...kept];
  const frames = [...candidates.map((candidate): BoxedStatblock => {
    const id = boxedId(candidate, teaching.boxes);
    const drawn = teaching.boxes[candidate.box ?? -1];
    if (id === undefined || !drawn) return { parts: candidate.parts };
    const parts = teaching.held?.find((own) => own.id === id)?.parts ?? (drawn.exact ? drawn : withWholeLines(book.boxes, drawn, candidate, others(candidate))).parts;
    return { id, parts, ...(drawn.exact ? { exact: true } : {}) };
  }), ...held, ...kept.filter(isFree)];
  const { through = [], corrections = [] } = teaching;
  const { schema, statblocks } = readThrough(book, frames, corrections, own);
  const read = frames.flatMap((frame) => statblocks.get(frame) ?? []);
  const before = saidAlike(through, corrections) ? null : readThrough(book, frames, through, own).statblocks;
  const named = read.map((statblock, at): ReadStatblock => {
    const of = held[at - candidates.length]?.id;
    const candidate = candidates[at];
    const alone = candidate?.box !== undefined && !learning.candidates.some(({ box, beside }) => beside && box === candidate.box);
    const drawn = alone ? teaching.boxes[candidate.box ?? -1] : undefined;
    const mixes = candidate !== undefined && frames[at]?.id !== undefined && holdsTwoNames(book.boxes, frames[at], candidates.filter((other) => other !== candidate), statblock.regions?.name?.[0]);
    const leaves = (mixes || (candidate && drawn && !drawn.exact && leftOut(book, candidate, drawn))) && !statblock.doubts.some((doubt) => doubt.kind === 'box-of-two');
    const was = frames[at]?.id === undefined ? undefined : before?.get(frames[at])?.fields;
    return { ...statblock, ...(candidate?.offers ? { offers: candidate.offers } : {}), ...(was ? { before: was } : {}), ...(of === undefined ? {} : { of }), ...(leaves ? { doubts: [plainDoubt('box-of-two'), ...statblock.doubts] } : {}) };
  });
  return { learning, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, ...(schema ? { schema } : {}), statblocks: withHeldBoxes(named, candidates, teaching.boxes) } };
}
