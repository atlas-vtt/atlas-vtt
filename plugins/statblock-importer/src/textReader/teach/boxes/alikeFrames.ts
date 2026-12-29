import type { BookLine } from '../../../detect/detectTypes';
import { endsSentence, HAS_WORD } from '../../../detect/textNorm';
import { unionAll } from '../../../geometry/rect';
import { kindWords, namingWords, openingWord, setAlike, settingOf } from './alikeWords';
import { linesInside } from './boxedRecords';
import type { BoxBook, BoxedStatblock, BoxPart } from './boxTypes';
import { pageLines } from './pageLines';
import { partsOfLines, sameGround } from './recordParts';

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

interface Kind {
  readonly length: number;
  readonly example: BoxedStatblock;
  readonly first: BookLine;
  readonly settings: ReadonlySet<string>;
  readonly words: ReadonlySet<string>;
  /** Rows it sets after the last one that prints such a word. */
  readonly tail: number;
  /** How far under the name the first such word may stand, in points: anywhere on the page where the boxed one's parts stand apart. */
  readonly reach: number;
  /** Its widest gap below the first word, in points. */
  readonly gap: number;
  /** It was boxed in parts one under the other, with text between that is not its own: only lines set as its own are. */
  readonly parted: boolean;
  /** Its end shows: what follows it in its column is set otherwise, stands off by a wide gap, or is the next one's name. */
  readonly ends: boolean;
}

/** A place prints this share of the words, and at least two where there are as many. */
const SHARED = 0.34;
/** A frame under this share of the boxed one's lines is a mention, not a statblock. */
const LEAST = 0.2;
/** Under this share of the boxed one's lines a frame may be a piece. */
const PIECE = 0.4;
/** A part is looked for elsewhere where this share of the words is still missing. */
const MISSING = 0.3;
/** The last text runs this many times as long as the boxed one's at most, and some rows more. */
const LONGER = 1.6;
const SPARE = 2;
/** Its stats start this many times as far down as the boxed one's at most, and some rows more, or as far as that one is high. */
const FURTHER = 2;
/** Points a line may reach over the column's edge. */
const EDGE = 6;
/** Gaps up to this many text sizes never end a statblock, whatever the boxed one's are. */
const GAP = 2;

const centre = (line: BookLine): number => (line.bbox[0] + line.bbox[2]) / 2;
const byRow = (a: BookLine, b: BookLine): number => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0];

function firstOf(lines: readonly BookLine[], part: BoxPart): BookLine | undefined {
  const own = [...linesInside(lines, { parts: [part] })].sort(byRow);
  const [top] = own;
  // Of the lines in the first row the one set largest is its title.
  return top && own.filter((line) => line.bbox[1] < (top.bbox[1] + top.bbox[3]) / 2).reduce((best, line) => (line.size > best.size + 0.5 ? line : best), top);
}

/** The first part, and those over or under it on its page. */
function sameColumn(parts: readonly BoxPart[]): BoxPart[] {
  const [head] = parts;
  return head ? parts.filter((part) => part === head || (part.page === head.page && Math.min(part.rect[2], head.rect[2]) > Math.max(part.rect[0], head.rect[0]))) : [];
}

function endShows(lines: readonly BookLine[], { parts }: BoxedStatblock, first: BookLine, settings: ReadonlySet<string>, gap: number): boolean {
  const last = parts[parts.length - 1];
  if (!last) return false;
  const next = column(pageLines(lines, last.page), last.rect[0], last.rect[2]).find((line) => (line.bbox[1] + line.bbox[3]) / 2 > last.rect[3]);
  return !next || settingOf(next) === settingOf(first) || !settings.has(settingOf(next)) || next.bbox[1] - last.rect[3] > widest(gap, first);
}

function reachOf(first: BookLine, own: readonly BookLine[], stats: BookLine | undefined): number {
  const top = first.bbox[1];
  const height = Math.max(...own.map((line) => line.bbox[3])) - top;
  return stats ? Math.max(height, FURTHER * (stats.bbox[1] - top) + SPARE * (stats.bbox[3] - stats.bbox[1])) : height;
}

/** The gap no statblock of the kind has inside it, in points. */
function widest(gap: number, first: BookLine): number {
  return Math.max(1.5 * gap, GAP * first.size);
}

function kindsOf(lines: readonly BookLine[], boxed: readonly BoxedStatblock[]): Kind[] {
  const each = boxed.flatMap((example) => {
    const first = example.parts[0] && firstOf(lines, example.parts[0]);
    const own = linesInside(lines, example);
    return first ? [{ example, first, own, words: new Set(own.flatMap((line) => [...namingWords(line, line === first)])) }] : [];
  });
  return each.map(({ example, first, own }): Kind => {
    const same = each.filter((other) => setAlike(other.first, first));
    const words = kindWords(lines, same.map((other) => other.words));
    const rows = [...own].sort((a, b) => a.page - b.page || byRow(a, b));
    const last = rows.findLastIndex((line) => [...namingWords(line, line === first)].some((word) => words.has(word)));
    const from = rows.findIndex((line) => line !== first && [...namingWords(line)].some((word) => words.has(word)));
    const gaps = rows.slice(from + 1).map((line, at) => (rows[from + at]?.page === line.page ? line.bbox[1] - (rows[from + at]?.bbox[3] ?? line.bbox[1]) : 0));
    const settings = new Set(own.map(settingOf));
    return { example, first, length: own.length, settings, ends: endShows(lines, example, first, settings, Math.max(0, ...gaps)), words, reach: example.parts.length > 1 ? Infinity : reachOf(first, own, rows[from]), tail: last < 0 ? 0 : rows.length - 1 - last, gap: Math.max(0, ...gaps), parted: sameColumn(example.parts).length > 1 };
  });
}

/** A line opening at the column's edge runs up to this many times its width: past that it is two columns' read as one. */
const LONG_LINE = 1.6;

/** The page's lines in the column from `x0` to `x1`, top to bottom. */
function column(page: readonly BookLine[], x0: number, x1: number): BookLine[] {
  const over = Math.max(EDGE, 0.15 * (x1 - x0));
  return page.filter((line) => {
    const { bbox: [left, , right] } = line;
    if (!line.text.trim() || left < x0 - over) return false;
    if (Math.abs(left - x0) <= EDGE) return right <= x0 + Math.max(LONG_LINE * (x1 - x0), x1 - x0 + over);
    return centre(line) >= x0 && centre(line) <= x1 && right <= x1 + over;
  }).sort(byRow);
}

interface Reading {
  readonly lines: readonly BookLine[];
  readonly found: ReadonlySet<string>;
}

/** The rows of `under` the statblock is made of: down to the last that prints one of its words, and what the boxed one sets after its last. */
function rowsOf(kind: Kind, under: readonly BookLine[], first: BookLine | null): Reading {
  const found = new Set<string>();
  let end = first ? 0 : -1;
  let begun = false;
  const own = (line: BookLine): string[] => [...namingWords(line, line === first)].filter((word) => kind.words.has(word));
  const wide = widest(kind.gap, kind.first);
  let bottom = -Infinity;
  for (const [at, line] of under.entries()) {
    if (begun && !kind.parted && line.bbox[1] - bottom > wide) break;
    const words = own(line);
    // Its stats stand about as far under the name as the boxed one's; words further down are another text's.
    if (first && !begun && line.bbox[1] - first.bbox[1] > kind.reach) break;
    if (words.length > 0) {
      begun = true;
      end = at;
      for (const word of words) found.add(word);
    }
    bottom = Math.max(bottom, line.bbox[3]);
  }
  const most = kind.ends ? Infinity : Math.ceil(LONGER * kind.tail) + SPARE;
  for (let at = end + 1; begun && at < under.length && at - end <= most; at++) {
    const line = under[at];
    const above = under[at - 1];
    if (!line || !above || !kind.settings.has(settingOf(line))) break;
    const gap = line.bbox[1] - above.bbox[3];
    if (!kind.parted && gap > wide) break;
    if (!kind.ends && endsSentence(above.text) && (kind.tail === 0 || gap > 0.6 * line.size)) break;
    end = at;
  }
  return { lines: under.slice(0, end + 1), found };
}

/** What the place at `first` prints of the kind, read in the boxed statblock's column laid under it. */
function placeAt(kind: Kind, first: BookLine, pageOf: (page: number) => readonly BookLine[], starts: ReadonlySet<BookLine>): Reading {
  const [head, ...others] = kind.example.parts;
  if (!head) return { lines: [], found: new Set() };
  const same = sameColumn(kind.example.parts).slice(1);
  const frame = unionAll([head, ...same].map((part) => part.rect)) ?? head.rect;
  const shifts = [...new Set([first.bbox[0] - kind.first.bbox[0], centre(first) - centre(kind.first), first.regionBox[0] - kind.first.regionBox[0], 0].map((shift) => Math.round(shift)))];
  const upTo = (lines: readonly BookLine[]): BookLine[] => {
    const next = lines.findIndex((line) => line !== first && starts.has(line));
    return next < 0 ? [...lines] : lines.slice(0, next);
  };
  let best: Reading = { lines: [first], found: new Set() };
  for (const shift of shifts) {
    const [x0, x1] = [frame[0] + shift, frame[2] + shift];
    if (centre(first) < x0 || centre(first) > x1) continue;
    const under = column(pageOf(first.page), x0, x1).filter((line) => line === first || line.bbox[1] >= first.bbox[1] - 1);
    const reading = rowsOf(kind, upTo([first, ...under.filter((line) => line !== first)]).filter((line) => line === first || !kind.parted || kind.settings.has(settingOf(line))), first);
    if (reading.found.size > best.found.size || (reading.found.size === best.found.size && reading.lines.length < best.lines.length && reading.found.size > 0)) best = reading;
  }
  for (const part of others.filter((each) => !same.includes(each))) {
    if (best.found.size >= (1 - MISSING) * kind.words.size) break;
    const page = first.page + part.page - head.page;
    const under = column(pageOf(page), part.rect[0], part.rect[2]);
    const opening = firstOf(pageOf(part.page), part);
    const from = under.findIndex((line) => opening !== undefined && settingOf(line) === settingOf(opening) && (openingWord(line) === openingWord(opening) || page === first.page));
    const more = from < 0 ? null : rowsOf(kind, upTo(under.slice(from)), null);
    if (more && [...more.found].some((word) => !best.found.has(word)) && !more.lines.some((line) => best.lines.includes(line))) best = { lines: [...best.lines, ...more.lines], found: new Set([...best.found, ...more.found]) };
  }
  return flowOn(kind, best, pageOf, upTo);
}

/** Rows into the next column the rest of a statblock may start: under a running head or a picture's caption. */
const INTO = 4;

/** The reading and what it goes on with at the head of the next column or page, where its own column ends with it and words are still missing. */
function flowOn(kind: Kind, reading: Reading, pageOf: (page: number) => readonly BookLine[], upTo: (lines: readonly BookLine[]) => BookLine[]): Reading {
  const last = reading.lines[reading.lines.length - 1];
  if (!last || reading.found.size === 0 || reading.found.size >= (1 - MISSING) * kind.words.size) return reading;
  const [left, , right] = last.regionBox;
  const below = column(pageOf(last.page), left, right).some((line) => line.bbox[1] > last.bbox[3] && kind.settings.has(settingOf(line)));
  if (below) return reading;
  const beyond = [...pageOf(last.page).filter((line) => line.regionBox[0] > centre(last) && line.regionBox[1] < last.bbox[1]), ...pageOf(last.page + 1)];
  const lacks = (line: BookLine): boolean => [...namingWords(line)].some((word) => kind.words.has(word) && !reading.found.has(word));
  const next = beyond.find(lacks);
  if (!next) return reading;
  const under = column(pageOf(next.page), next.regionBox[0], next.regionBox[2]);
  const from = under.indexOf(next);
  // A name over it makes it another's.
  if (from < 0 || from >= INTO || upTo(under).length <= from) return reading;
  const more = rowsOf(kind, upTo(under.slice(from)), null);
  return more.lines.some((line) => reading.lines.includes(line)) ? reading : { lines: [...reading.lines, ...more.lines], found: new Set([...reading.found, ...more.found]) };
}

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
    const enough = ({ found }: Reading): boolean => found.size >= SHARED * kind.words.size && found.size >= Math.min(2, kind.words.size) && found.size > 0;
    for (const { place, reading } of read) {
      if (!enough(reading) || reading.lines.length < LEAST * kind.length) continue;
      if (reading.lines.some((line) => taken.has(line.index))) continue;
      const score = reading.found.size / kind.words.size;
      if (score > (best.get(place.index)?.score ?? 0)) best.set(place.index, { parts: partsOfLines(reading.lines), score, first: place, words: reading.found, short: reading.lines.length < PIECE * kind.length, settings: kind.settings });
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
 * a second one's first line (one of `starts`), runs
 * on far past it over text set otherwise, prints clearly fewer of the words, or starts further down, under the name.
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
