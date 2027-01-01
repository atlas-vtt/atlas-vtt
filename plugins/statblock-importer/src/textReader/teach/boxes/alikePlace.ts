import type { BookLine } from '../../../detect/detectTypes';
import { endsSentence } from '../../../detect/textNorm';
import { unionAll } from '../../../geometry/rect';
import { centre, column, firstOf, sameColumn, SPARE, widest, type Kind } from './alikeKind';
import { namingWords, openingWord, settingOf } from './alikeWords';
import type { BoxPart } from './boxTypes';
import { partsOfLines } from './recordParts';

/**
 * One place of a Book read as a statblock of the kind the user boxed: the boxed one's column laid under its
 * first line, down to the last row that prints one of the kind's words and on as the boxed one ends;
 * then, while words are missing, where the boxed one's further parts stand, and at the head of the
 * next column or page. Pure.
 */

/** A part is looked for elsewhere where this share of the words is still missing. */
const MISSING = 0.3;
/** The last text runs this many times as long as the boxed one's at most, and some rows more. */
const LONGER = 1.6;
/** Points of room around the lines, so a box takes in their ink. */
const ROOM = 2;

export interface Place {
  readonly lines: readonly BookLine[];
  /** The kind's words it prints. */
  readonly found: ReadonlySet<string>;
  readonly parts: readonly BoxPart[];
}

type Reading = Omit<Place, 'parts'>;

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

/** One box round the lines: where the boxed statblock is one box, so is its like, however its text lies in it. */
function cardOf(page: number, lines: readonly BookLine[]): BoxPart[] {
  const ink = unionAll(lines.map((line) => line.bbox));
  return ink ? [{ page, rect: [ink[0] - ROOM, ink[1] - ROOM, ink[2] + ROOM, ink[3] + ROOM] }] : [];
}

/** What the place at `first` prints of the kind, read in the boxed statblock's column laid under it. */
export function placeAt(kind: Kind, first: BookLine, pageOf: (page: number) => readonly BookLine[], starts: ReadonlySet<BookLine>): Place {
  const [head, ...others] = kind.example.parts;
  if (!head) return { lines: [], found: new Set(), parts: [] };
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
  const parts = kind.example.parts.length === 1 ? cardOf(first.page, best.lines) : null;
  const under = best.lines;
  for (const part of others.filter((each) => !same.includes(each))) {
    if (best.found.size >= (1 - MISSING) * kind.words.size) break;
    const page = first.page + part.page - head.page;
    const there = column(pageOf(page), part.rect[0], part.rect[2]);
    const opening = firstOf(pageOf(part.page), part);
    const from = there.findIndex((line) => opening !== undefined && settingOf(line) === settingOf(opening) && (openingWord(line) === openingWord(opening) || page === first.page));
    const more = from < 0 ? null : rowsOf(kind, upTo(there.slice(from)), null);
    if (more && [...more.found].some((word) => !best.found.has(word)) && !more.lines.some((line) => best.lines.includes(line))) best = { lines: [...best.lines, ...more.lines], found: new Set([...best.found, ...more.found]) };
  }
  const { lines, found } = flowOn(kind, best, pageOf, upTo);
  return { lines, found, parts: parts ? [...parts, ...partsOfLines(lines.filter((line) => !under.includes(line)))] : partsOfLines(lines) };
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

