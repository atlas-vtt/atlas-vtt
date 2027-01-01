import type { BookLine } from '../../../detect/detectTypes';
import { HAS_WORD } from '../../../detect/textNorm';
import { firstOf, kindsOf } from './alikeKind';
import { placeAt, type Place } from './alikePlace';
import { namingWords, setAlike, settingOf } from './alikeWords';
import { linesInside } from './boxedRecords';
import type { BoxBook, BoxedStatblock } from './boxTypes';
import { pageLines } from './pageLines';
import { sameGround } from './recordParts';

/**
 * The statblocks of a Book made as one the user boxed is. A book sets its creatures' names in one face
 * and size and prints the same words under each, so every line set as the boxed one's first line is
 * a place to look at: the boxed statblock's own column is laid under it, and the words the boxed one
 * prints before its values are looked for there, down to the next such place. No word has to be known as a label and
 * no line has to read as a name. Where the boxed one goes on in another column or on the next page,
 * so may the place. Pure.
 */

export interface AlikeFrame extends BoxedStatblock {
  /** The share of the boxed statblock's words it prints: 0 to 1. */
  readonly score: number;
  /** Its first line, and the words of the boxed one it prints. */
  readonly first: BookLine;
  readonly words: ReadonlySet<string>;
  /** Far shorter than the boxed one: it may be a piece of a statblock. */
  readonly short: boolean;
  /** How the lines of the boxed one are set. */
  readonly settings: ReadonlySet<string>;
}

/** A place prints this share of the words, and at least two where there are as many. */
const SHARED = 0.34;
/** A frame under this share of the boxed one's lines is a mention, not a statblock. */
const LEAST = 0.2;
/** Under this share of the boxed one's lines a frame may be a piece. */
const PIECE = 0.4;
/** The line may be such a place: about as long as the boxed one's first, opening as it does, and no wrapped rest of the line over it. */
function mayOpen(lines: readonly BookLine[], line: BookLine, first: BookLine): boolean {
  const [text, own] = [line.text.trim(), first.text.trim()];
  if (text.length > 2.5 * own.length + 15 || (/^\p{Ll}/u.test(text) && !/^\p{Ll}/u.test(own))) return false;
  if (HAS_WORD.test(own) && !HAS_WORD.test(text)) return false;
  const above = lines[line.index - 1];
  return !above || above.page !== line.page || above.look !== line.look || line.bbox[1] - above.bbox[3] > 0.5 * line.size || line.bbox[1] <= above.bbox[1];
}

/** The statblocks made as those `boxed`, each framed, none on a line of `taken`; the Book's order. */
export function alikeFrames(book: BoxBook, boxed: readonly BoxedStatblock[], taken: ReadonlySet<number>): AlikeFrame[] {
  const { lines } = book;
  const kinds = kindsOf(lines, boxed);
  const best = new Map<number, AlikeFrame>();
  for (const kind of kinds) {
    const near = lines.filter((line) => line.text.trim() && setAlike(line, kind.first) && mayOpen(lines, line, kind.first));
    const exact = new Set(near.filter((line) => settingOf(line) === settingOf(kind.first)).map((line) => line.page));
    // A name fitted to its bar stands alone on its page; beside names of the full size a smaller line is text.
    const places = near.filter((line) => settingOf(line) === settingOf(kind.first) || !exact.has(line.page));
    const starts = new Set(places);
    const read = places.map((place) => ({ place, reading: placeAt(kind, place, (page) => pageLines(lines, page), starts) }));
    const enough = ({ found }: Place): boolean => found.size >= SHARED * kind.words.size && found.size >= Math.min(2, kind.words.size) && found.size > 0;
    for (const { place, reading } of read) {
      if (!enough(reading) || reading.lines.length < LEAST * kind.length) continue;
      if (reading.lines.some((line) => taken.has(line.index))) continue;
      const score = reading.found.size / kind.words.size;
      if (score > (best.get(place.index)?.score ?? 0)) best.set(place.index, { parts: reading.parts, score, first: place, words: reading.found, short: reading.lines.length < PIECE * kind.length, settings: kind.settings });
    }
  }
  // Two places on one ground are one statblock: the one that prints more of the words is its name's, a line under it starts the other.
  const kept: AlikeFrame[] = [];
  for (const frame of [...best.values()].sort((a, b) => b.words.size - a.words.size || a.parts.length - b.parts.length || a.first.index - b.first.index)) {
    if (!kept.some((other) => sameGround(other, frame))) kept.push(frame);
  }
  return kept.sort((a, b) => a.first.index - b.first.index);
}

/** A frame with this many times the lines runs on over what follows. */
const SWOLLEN = 1.5;
/** A frame printing nearly all the words of the other loses nothing against it. */
const NEARLY = 0.9;

/**
 * `frame` frames its statblock better than `other`, found on the same ground otherwise: that one holds
 * a second one's first line (one of `starts`), runs on far past it over text set otherwise, lies in
 * pieces where this is one box, prints clearly fewer of the words, or starts further down, under the name.
 */
export function framesBetter(book: BoxBook, frame: AlikeFrame, other: BoxedStatblock, starts: ReadonlySet<BookLine>): boolean {
  if (frame.words.size < 2) return false;
  const lines = linesInside(book.lines, other);
  if (!lines.includes(frame.first) || (!frame.short && lines.some((line) => line !== frame.first && starts.has(line)))) return true;
  const first = other.parts[0] && firstOf(book.lines, other.parts[0]);
  const own = linesInside(book.lines, frame);
  if ((first === frame.first || !frame.short) && lines.length > SWOLLEN * own.length) {
    const beyond = lines.filter((line) => !own.includes(line));
    if (beyond.filter((line) => !frame.settings.has(settingOf(line))).length > beyond.length / 2) return true;
  }
  if (first === frame.first && frame.parts.length === 1 && new Set(other.parts.map((part) => part.page)).size < other.parts.length) return true;
  const words = new Set(lines.flatMap((line) => [...namingWords(line, line === first)]));
  return [...frame.words].filter((word) => words.has(word)).length < NEARLY * frame.words.size;
}

/** `other` goes on with the statblock in `own` past where that ends: it starts at the same line, over text set as its own is, and over no second name. */
export function goesOn(book: BoxBook, own: BoxedStatblock, other: BoxedStatblock): boolean {
  const lines = linesInside(book.lines, own);
  const beyond = linesInside(book.lines, other).filter((line) => !lines.includes(line));
  const first = own.parts[0] && firstOf(book.lines, own.parts[0]);
  const settings = new Set(lines.map(settingOf));
  if (!first || (other.parts[0] && firstOf(book.lines, other.parts[0])) !== first) return false;
  return beyond.every((line) => settingOf(line) !== settingOf(first)) && beyond.filter((line) => settings.has(settingOf(line))).length > beyond.length / 2;
}
