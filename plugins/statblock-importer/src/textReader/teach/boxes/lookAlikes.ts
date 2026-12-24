import type { BookLine, StatRecord } from '../../../detect/detectTypes';
import { nameLike } from '../../../detect/nameLines';
import { recordBody } from '../../../detect/recordBounds';
import { endsSentence, HAS_WORD, NUMBER, wordCount } from '../../../detect/textNorm';
import { LARGER_LINE_PT, NAME_MAX_CHARS, NAME_MAX_WORDS } from '../../../rules/thresholds';
import type { BoxBook, BoxedStatblock } from './boxTypes';
import { recordStatblock, statblockOverlap } from './recordParts';
import { recordOf, withTaughtRecords } from './boxedRecords';
import { tailLabels } from './nameTail';
import type { Sections } from './insideSections';

/**
 * Every place of the Book that starts as the statblocks the user boxed where detection found none
 * start (`boxedRecords`): a line set in the face of a boxed statblock's name (a book
 * sets its creatures' names in one face, whatever size and colour the page gives them), shaped as
 * a name (short, not a sentence, not the wrapped rest of the line above; no label, but in a slot tail
 * after the name where the boxed statblocks' name lines carry that label so: `tailLabels`), whose record
 * holds labels the boxed statblocks of that face hold, its first in the face their stats start in
 * and about as far under the name. The labels are the Book's recurring ones (`recurringLabels`), so
 * a heading over prose in the same face, which holds none of them near it, starts nothing. A found
 * record reaches as detection's reach (`recordBody`): to the next start (its own kind's, or a line
 * in the look detection's statblock names are set in, unless the boxed statblocks hold that look
 * under their names: a section heading detection took for a name), a larger heading or a wide gap, across a
 * page or column break only where the text runs on. It takes no line a record already holds, nor a
 * lone number in a face the boxed statblocks never use (the page's number), and is offered less
 * sure than detected records of a taught kind. A place that covers a statblock the user said is
 * none is left out. A record starting at a heading the boxed statblocks print inside themselves
 * (`sectionsOf`) holds no line and ends nothing.
 */

/** Labels a found record must share with the boxed statblocks of its face, where they hold that many. */
const MIN_SHARED_LABELS = 2;
/** A found record is left out when it covers this much of the ground of a statblock the user said is none. */
const SAME_GROUND = 0.5;
/** A wrapped name goes on within this gap (em) under the line above, as `wrapsName` reads it. */
const WRAP_GAP_MIN = -0.6;
const WRAP_GAP_MAX = 0.8;
/** A creature's lines before its stats run this many longer than the boxed ones' (one box tells no spread). */
const REACH_SLACK = 2;
/** A found record's certainty: that of a full-scored record of a kind no box taught (`FAR_CERTAINTY`). */
export const FOUND_SCORE = 0.5;

interface TaughtKind {
  readonly variant: string;
  readonly labels: Set<string>;
  /** The faces the boxed statblocks' first labelled lines are set in. */
  readonly statFaces: Set<string>;
  /** Every face the boxed statblocks' lines are set in. */
  readonly faces: Set<string>;
  /** The labels the boxed statblocks' name lines carry in their slot tails. */
  readonly tails: Set<string>;
  /** The most lines a boxed statblock sets between its name and its first labelled line. */
  reach: number;
}

/** The font of a look, whatever size and colour it is set in. */
export function faceOf(look: string): string {
  return look.split('|')[0] ?? '';
}

function faceAt(book: BoxBook, index: number): string {
  return faceOf(book.lines[index]?.look ?? '');
}

/** `below` goes on with the name in `above`: the same face and column, set right under it. */
function continuesName(above: BookLine, below: BookLine): boolean {
  if (faceOf(above.look) !== faceOf(below.look) || above.page !== below.page || above.column !== below.column) return false;
  const gap = below.bbox[1] - above.bbox[3];
  return gap >= WRAP_GAP_MIN * below.size && gap < WRAP_GAP_MAX * below.size;
}

const NO_TAILS: ReadonlySet<string> = new Set();

/** The line holds no label, or only labels of `tails` in its own slot tail. */
function unlabelled(book: BoxBook, line: BookLine, tails: ReadonlySet<string>): boolean {
  const labels = book.labels[line.index] ?? [];
  return labels.length === 0 || (labels.every((label) => tails.has(label)) && tailLabels(line, labels) !== null);
}

export function startsName(book: BoxBook, line: BookLine, tails: ReadonlySet<string> = NO_TAILS): boolean {
  const text = line.text.trim();
  const above = book.lines[line.index - 1];
  if (!unlabelled(book, line, tails) || line.bullet || !HAS_WORD.test(text)) return false;
  if (text.length > NAME_MAX_CHARS || wordCount(text) > NAME_MAX_WORDS || /[.,;:]$/.test(text)) return false;
  return !above || !continuesName(above, line);
}

/** The name's lines from its first: those going on under it. */
export function nameLinesFrom(book: BoxBook, start: BookLine, held: (line: BookLine) => boolean): number[] {
  const names = [start.index];
  let above = start;
  let next = book.lines[start.index + 1];
  while (next && held(next) && continuesName(above, next) && (book.labels[next.index] ?? []).length === 0) {
    names.push(next.index);
    above = next;
    next = book.lines[next.index + 1];
  }
  return names;
}

/** The body up to the first page or column break the text does not run on across: the line above ends a sentence, or the line below is set in another face or larger. */
function throughBreaks(lines: readonly BookLine[], body: readonly number[]): number[] {
  for (let at = 1; at < body.length; at++) {
    const above = lines[body[at - 1] ?? -1];
    const below = lines[body[at] ?? -1];
    if (!above || !below) return body.slice(0, at);
    if (above.page === below.page && above.column === below.column) continue;
    if (endsSentence(above.text) || faceOf(above.look) !== faceOf(below.look) || below.size > above.size + LARGER_LINE_PT) return body.slice(0, at);
  }
  return [...body];
}

function labelsOf(book: BoxBook, indices: readonly number[]): Set<string> {
  return new Set(indices.flatMap((index) => book.labels[index] ?? []));
}

/** What the boxed records set in one name face tell of how a statblock of theirs starts. */
function taughtKinds(book: BoxBook, boxed: readonly StatRecord[]): Map<string, TaughtKind> {
  const kinds = new Map<string, TaughtKind>();
  for (const record of boxed) {
    const face = faceAt(book, record.nameLines[0] ?? -1);
    const kind = kinds.get(face) ?? { variant: record.variant, labels: new Set<string>(), statFaces: new Set<string>(), faces: new Set<string>(), tails: new Set<string>(), reach: 0 };
    kinds.set(face, kind);
    const name = book.lines[record.nameLines[0] ?? -1];
    for (const label of (name && tailLabels(name, book.labels[name.index] ?? [])) ?? []) kind.tails.add(label);
    const own = [...record.nameLines, ...record.lines];
    for (const label of labelsOf(book, own)) kind.labels.add(label);
    for (const index of own) kind.faces.add(faceAt(book, index));
    const stats = record.lines.findIndex((index) => (book.labels[index] ?? []).length > 0);
    const statLine = book.lines[record.lines[stats] ?? -1];
    if (statLine) {
      kind.statFaces.add(faceOf(statLine.look));
      kind.reach = Math.max(kind.reach, stats);
    }
  }
  return kinds;
}

/** The body's first line holding a label of the kind is set in its stats' face, about as far under the name as the boxed ones'. */
function statsInPlace(book: BoxBook, kind: TaughtKind, body: readonly number[]): boolean {
  const stats = body.findIndex((index) => (book.labels[index] ?? []).some((label) => kind.labels.has(label)));
  const line = book.lines[body[stats] ?? -1];
  return line !== undefined && stats <= kind.reach + REACH_SLACK && kind.statFaces.has(faceOf(line.look));
}

export function lookAlikes(book: BoxBook, boxed: readonly StatRecord[], rejected: readonly BoxedStatblock[], sections: Sections | null = null): StatRecord[] {
  const { lines } = book;
  const kinds = taughtKinds(book, boxed);
  const held = withTaughtRecords(lines, book.detection, boxed).records.filter((record) => boxed.includes(record) || !sections?.looks.has(lines[record.nameLines[0] ?? -1]?.look ?? ''));
  const taken = new Set(held.flatMap((record) => [...record.nameLines, ...record.lines]));
  const starts = lines.filter((line) => {
    const kind = kinds.get(faceOf(line.look));
    return kind !== undefined && kind.labels.size > 0 && !taken.has(line.index) && startsName(book, line, kind.tails);
  });
  const named = new Set(book.detection.variants.flatMap((variant) => (variant.statblock ? [variant.start] : [])));
  const inside = new Set(boxed.flatMap((record) => record.lines.map((index) => lines[index]?.look ?? '')));
  const otherNames = lines.flatMap((line) => (named.has(line.look) && !inside.has(line.look) ? [line.index] : []));
  const bounds = [...new Set([...starts.map((line) => line.index), ...otherNames, ...held.flatMap((record) => record.nameLines.slice(0, 1))])].sort((a, b) => a - b);
  const isName = (line: BookLine): boolean => nameLike(lines, line, book.labels[line.index] ?? []);
  const found: StatRecord[] = [];
  for (const start of starts) {
    const kind = kinds.get(faceOf(start.look));
    if (!kind || taken.has(start.index)) continue;
    const names = nameLinesFrom(book, start, (line) => !taken.has(line.index));
    const last = names[names.length - 1] ?? start.index;
    const next = bounds.find((bound) => bound > last) ?? lines.length;
    const keeps = (index: number): boolean => {
      const line = lines[index];
      return line !== undefined && !taken.has(index) && !(NUMBER.test(line.text.trim()) && !kind.faces.has(faceOf(line.look)));
    };
    const body = throughBreaks(lines, recordBody(lines, names, next, isName).lines.filter(keeps));
    const labels = labelsOf(book, body);
    const shared = [...labels].filter((label) => kind.labels.has(label)).length;
    if (shared < Math.min(MIN_SHARED_LABELS, kind.labels.size) || !statsInPlace(book, kind, body)) continue;
    const record = recordOf(lines, book.labels, names, body, kind.variant, { score: FOUND_SCORE, reasons: ['Starts as the statblocks the user boxed start, and holds their labels.'] });
    if (!record || rejected.some((no) => statblockOverlap(no, recordStatblock(lines, record)) >= SAME_GROUND)) continue;
    found.push(record);
    for (const index of [...names, ...body]) taken.add(index);
  }
  return found;
}

/** The faces the Book sets statblock names in: those detection's statblock kinds start with, and those of the boxed names. */
export function nameFaces(book: BoxBook, boxed: readonly StatRecord[]): Set<string> {
  const starts = book.detection.variants.flatMap((variant) => (variant.statblock ? [faceOf(variant.start)] : []));
  return new Set([...starts, ...boxed.map((record) => faceAt(book, record.nameLines[0] ?? -1))]);
}

/** One of the Book's recurring labels stands on two of the record's lines. */
function labelTwice(book: BoxBook, record: StatRecord): boolean {
  const seen = new Set<string>();
  for (const index of record.lines) {
    for (const label of new Set(book.labels[index] ?? [])) {
      if (seen.has(label)) return true;
      seen.add(label);
    }
  }
  return false;
}

/**
 * A record that runs on over another statblock: under its name it holds a line set in a name face
 * and shaped as a name, or a recurring label a second time.
 */
export function runsOver(book: BoxBook, record: StatRecord, faces: ReadonlySet<string>): boolean {
  return labelTwice(book, record) || record.lines.some((index) => {
    const line = book.lines[index];
    return line !== undefined && faces.has(faceOf(line.look)) && startsName(book, line);
  });
}
