import type { BookLine } from '../../../detect/detectTypes';
import { nameLike } from '../../../detect/nameLines';
import { recordBody } from '../../../detect/recordBounds';
import { endsSentence, normKey, wordCount } from '../../../detect/textNorm';
import { overlapArea, rectArea, unionAll } from '../../../geometry/rect';
import { NAME_MAX_CHARS, NAME_MAX_WORDS } from '../../../rules/thresholds';
import type { BoxBook, BoxedStatblock } from './boxTypes';
import { inside, linesInside } from './boxedRecords';
import { faceOf, nameLinesFrom, startsName } from './lookAlikes';

/**
 * The statblocks the Book shows that nothing found. A statblock sets most of its labels on one stat
 * line, so a line holding at least half the labels of the stat line of a statblock the user
 * confirmed (each on its own, so confirming one more never makes a stat line none), that no record
 * holds and no candidate or refused box covers, is the stat line of a statblock nobody saw, however
 * its name is set, unless a sentence of prose runs on into it (a creature the text mentions). It is
 * framed from its heading (the nearest short line above it in its column, set in another face than
 * the lines it heads, its description between them) as far as detection reaches a record, in that
 * column and short of the next place.
 *
 * A Book sets one kind's statblocks in one look, its name in one face and its stats in another, and
 * a kind recurs, so a place is offered only in a look two places share (a lone stat line under a
 * heading of its own is a rule, a table or an index entry), and the place to ask
 * about is the first of the look with the most places that no statblock confirmed or answered has:
 * one answer teaches its whole kind. None is offered in a look a statblock the user said is none
 * has while none confirmed has it, nor where a candidate mostly covers it already, nor on a page
 * where a candidate holds no stat line (its stats stand apart from its name, in a sidebar or a box,
 * and the stat line is its own), nor under a heading several places share (a label over stats
 * whose statblock is named elsewhere, not a name). Pure.
 */

/** A creature's description before its stats runs at most this many lines. */
const MAX_DESCRIPTION = 16;
/** Its stats run at most this many lines after the first. */
const MAX_STATS = 12;
/** A place this much under a candidate's boxes is that candidate, framed otherwise. */
const COVERED = 0.5;

/** A statblock nothing found, framed, and whether a statblock the user confirmed or answered has its look. */
export interface UnseenPlace {
  readonly statblock: BoxedStatblock;
  readonly known: boolean;
}

export interface Unseen {
  /** In book order. */
  readonly places: readonly UnseenPlace[];
  /** The place to ask about first, by its index; null once every look was confirmed or answered. */
  readonly ask: number | null;
}

/** What the user has said: the statblocks they drew or confirmed, those they answered, and those they said are none. */
export interface Said {
  readonly confirmed: readonly BoxedStatblock[];
  readonly answered: readonly BoxedStatblock[];
  readonly refused: readonly BoxedStatblock[];
}

function labelCount(book: BoxBook, line: BookLine): number {
  return new Set(book.labels[line.index] ?? []).size;
}

/** A value as a line's key words read it: a number or a dice term ("16", "1d10", "d6"). */
const VALUE = /^\d|^d\d+$/;

/** A value stands beside one of the line's labels, after it ("AC 16", "HP: 5") or before it ("12 STR"). */
function setsValue(book: BoxBook, line: BookLine): boolean {
  const words = normKey(line.text).split(' ');
  return (book.labels[line.index] ?? []).some((label) => {
    const own = label.split(' ');
    return words.some((_, at) => own.every((word, step) => words[at + step] === word) && [words[at - 1], words[at + own.length]].some((beside) => beside !== undefined && VALUE.test(beside)));
  });
}

/**
 * A statblock's stat line: its line holding the most labels a value stands beside. A label that
 * leads a line of prose ("Demeanour: Gruff, kind.") sets none, so a box of a name, a description
 * and such lines holds no stat line (its stats go on in a part not boxed); taken for one, it would
 * make every line holding one of those labels a statblock.
 */
function statLine(book: BoxBook, statblock: BoxedStatblock): BookLine | undefined {
  return linesInside(book.lines, statblock).filter((line) => setsValue(book, line)).reduce<BookLine | undefined>((most, line) => (labelCount(book, line) > (most ? labelCount(book, most) : 0) ? line : most), undefined);
}

/** The faces a statblock sets its name and its stats in. */
function lookOf(book: BoxBook, statblock: BoxedStatblock): string | null {
  const name = linesInside(book.lines, statblock)[0];
  const stats = statLine(book, statblock);
  return name && stats ? `${faceOf(name.look)}>${faceOf(stats.look)}` : null;
}

function faceAt(book: BoxBook, index: number): string {
  return faceOf(book.lines[index]?.look ?? '');
}

function sameColumn(a: BookLine, b: BookLine): boolean {
  return a.page === b.page && a.column === b.column;
}

/** The name lines of a heading at `line`: a short name whose lines are followed by a line in another face. */
function headingAt(book: BoxBook, line: BookLine, free: (line: BookLine) => boolean): number[] | null {
  if (!startsName(book, line)) return null;
  const names = nameLinesFrom(book, line, free);
  const text = names.map((index) => book.lines[index]?.text.trim() ?? '').join(' ');
  const after = book.lines[(names[names.length - 1] ?? line.index) + 1];
  if (text.length > NAME_MAX_CHARS || wordCount(text) > NAME_MAX_WORDS || !after) return null;
  return faceOf(after.look) !== faceOf(line.look) ? names : null;
}

/** A sentence of prose runs on into the line: the line above is long and does not end. */
function inProse(book: BoxBook, line: BookLine): boolean {
  const above = book.lines[line.index - 1];
  return above !== undefined && sameColumn(above, line) && wordCount(above.text) > NAME_MAX_WORDS && !endsSentence(above.text);
}

/** The heading over a stat line, climbing its column through free lines that hold no stats. */
function headingOver(book: BoxBook, stat: BookLine, free: (line: BookLine) => boolean, stats: (line: BookLine) => boolean): number[] | null {
  if (inProse(book, stat)) return null;
  for (let at = stat.index - 1; at >= stat.index - MAX_DESCRIPTION; at--) {
    const line = book.lines[at];
    if (!line || !sameColumn(line, stat) || !free(line) || stats(line)) return null;
    const names = headingAt(book, line, free);
    if (names) return names;
  }
  return null;
}

/** The stat line and the stats after it. */
function statsFrom(book: BoxBook, stat: BookLine, free: (line: BookLine) => boolean): number[] {
  const face = faceOf(stat.look);
  const out = [stat.index];
  for (let at = stat.index + 1; at <= stat.index + MAX_STATS; at++) {
    const line = book.lines[at];
    const above = book.lines[at - 1];
    if (!line || !above || !sameColumn(line, stat) || !free(line) || headingAt(book, line, free)) break;
    const goesOn = faceOf(line.look) === face || (book.labels[at] ?? []).length > 0 || !endsSentence(above.text);
    if (!goesOn) break;
    out.push(at);
  }
  return out;
}

/**
 * The lines under a place's name: as far as detection reaches a record (`recordBody`), within the
 * stat line's column and short of the next place or a line something else holds; where that ends
 * before the stat line, the description and the stats alone.
 */
function placeBody(book: BoxBook, names: readonly number[], stat: BookLine, next: number, free: (line: BookLine) => boolean): number[] {
  const { lines } = book;
  const last = names[names.length - 1] ?? stat.index;
  const between = Array.from({ length: stat.index - last - 1 }, (_, at) => last + 1 + at);
  const isName = (line: BookLine): boolean => nameLike(lines, line, book.labels[line.index] ?? []);
  const reach = recordBody(lines, names, next, isName).lines;
  const end = reach.findIndex((index) => {
    const line = lines[index];
    return !line || !sameColumn(line, stat) || (index > stat.index && !free(line));
  });
  const body = end < 0 ? reach : reach.slice(0, end);
  return body.includes(stat.index) ? body : [...between, ...statsFrom(book, stat, free)];
}

function coveredShare({ parts }: BoxedStatblock, boxes: readonly BoxedStatblock[]): number {
  const area = parts.reduce((sum, part) => sum + rectArea(part.rect), 0);
  const shared = parts.reduce((sum, part) => sum + boxes.reduce((inner, box) => inner + box.parts.reduce((own, other) => own + (other.page === part.page ? overlapArea(part.rect, other.rect) : 0), 0), 0), 0);
  return area > 0 ? shared / area : 1;
}

function frame(book: BoxBook, indices: readonly number[]): BoxedStatblock | null {
  const lines = indices.flatMap((index) => book.lines[index] ?? []);
  const first = lines[0];
  const rect = unionAll(lines.map((line) => line.bbox));
  return first && rect ? { parts: [{ page: first.page, rect }] } : null;
}

/** The first place of the look with the most places, among looks nobody confirmed or answered. */
function toAsk(looks: readonly string[], known: ReadonlySet<string>): number | null {
  const counts = new Map<string, number>();
  for (const look of looks) if (!known.has(look)) counts.set(look, (counts.get(look) ?? 0) + 1);
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  return most ? looks.indexOf(most[0]) : null;
}

/** `held`: the lines a record holds; `covered`: the candidates' boxes. */
export function unseenStatblocks(book: BoxBook, said: Said, covered: readonly BoxedStatblock[], held: ReadonlySet<number>): Unseen {
  const taught = said.confirmed.flatMap((statblock) => {
    const line = statLine(book, statblock);
    return line ? [new Set(book.labels[line.index] ?? [])] : [];
  });
  if (taught.length === 0) return { places: [], ask: null };
  const looks = (statblocks: readonly BoxedStatblock[]): string[] => statblocks.flatMap((statblock) => lookOf(book, statblock) ?? []);
  const confirmed = new Set(looks(said.confirmed));
  const refused = new Set(looks(said.refused).filter((look) => !confirmed.has(look)));
  const known = new Set([...confirmed, ...looks(said.answered)]);
  const boxes = [...covered, ...said.refused];
  const taken = new Set(held);
  const free = (line: BookLine): boolean => !taken.has(line.index) && !boxes.some((box) => box.parts.some((part) => inside(line, part)));
  const stats = (line: BookLine): boolean => {
    const own = new Set(book.labels[line.index] ?? []);
    return taught.some((labels) => [...labels].filter((label) => own.has(label)).length >= Math.ceil(labels.size / 2));
  };
  const statLines = book.lines.filter(stats);
  const apart = new Set(covered.flatMap((box) => (statLines.some((line) => box.parts.some((part) => inside(line, part))) ? [] : box.parts.map((part) => part.page))));
  const starts: { readonly names: readonly number[]; readonly stat: BookLine }[] = [];
  for (const line of statLines) {
    if (!free(line)) continue;
    const names = headingOver(book, line, free, stats);
    const first = names?.[0];
    if (!names || first === undefined) continue;
    starts.push({ names, stat: line });
    for (let index = first; index <= line.index; index++) taken.add(index);
  }
  const titles = starts.map(({ names }) => normKey(book.lines[names[0] ?? -1]?.text ?? ''));
  const found: { readonly place: BoxedStatblock; readonly look: string }[] = [];
  starts.forEach(({ names, stat }, at) => {
    const first = names[0] ?? stat.index;
    if (titles.filter((title) => title === titles[at]).length > 1) return;
    const own = [...names, ...placeBody(book, names, stat, starts[at + 1]?.names[0] ?? book.lines.length, free)];
    const place = frame(book, own);
    if (!place || coveredShare(place, covered) >= COVERED || apart.has(stat.page)) return;
    found.push({ place, look: `${faceAt(book, first)}>${faceOf(stat.look)}` });
  });
  const kept = found.filter(({ look }) => !refused.has(look) && found.filter((other) => other.look === look).length > 1);
  return { places: kept.map(({ place, look }) => ({ statblock: place, known: known.has(look) })), ask: toAsk(kept.map(({ look }) => look), known) };
}
