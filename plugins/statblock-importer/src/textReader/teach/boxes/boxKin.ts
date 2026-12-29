import type { BookLine } from '../../../detect/detectTypes';
import { LARGER_LINE_PT } from '../../../rules/thresholds';
import { labelsUnder, mayName, nearestHeadings, PARAGRAPH, SHARED, styleOf } from './boxStart';
import type { BoxBook } from './boxTypes';

/**
 * What the Book prints under names set as a statblock's: its kin, the nearest headings in the name's
 * style with labels the name has under it. The styles and labels most of them hold before the next such
 * name are the ones a statblock of this kind is made of, so a box that stops halfway down one can be
 * told from a box that holds it all. Pure.
 */

export interface Kin {
  readonly count: number;
  /** The styles lines start in, and the labels, that enough of the kin hold. */
  readonly styles: ReadonlySet<string>;
  readonly labels: ReadonlySet<string>;
  /** The labels most of them hold. */
  readonly typical: ReadonlySet<string>;
  /** Of each of them, the share of those labels it holds, least first. */
  readonly shares: readonly number[];
  /** The styles nearly all of them take up again in after a paragraph gap. */
  readonly afterGap: ReadonlySet<string>;
}

const NONE: Kin = { count: 0, styles: new Set(), labels: new Set(), typical: new Set(), shares: [], afterGap: new Set() };
/** Kin it takes to tell what recurs. */
const FEWEST = 2;
/** What this share of the kin holds belongs to the kind. */
const HELD = 0.4;
/** A style that goes on over a gap does so in this share of the kin: what follows a statblock differs from one to the next. */
const GOES_ON = 0.65;
/** Lines a statblock is looked through at most. */
const LONGEST = 80;

function common(sets: readonly ReadonlySet<string>[], share = HELD): Set<string> {
  const counts = new Map<string, number>();
  for (const set of sets) for (const each of set) counts.set(each, (counts.get(each) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= share * sets.length).map(([each]) => each));
}

function bodyOf(book: BoxBook, name: BookLine): BookLine[] {
  const body: BookLine[] = [];
  for (let at = name.index + 1; at <= name.index + LONGEST; at++) {
    const line = book.lines[at];
    if (!line || line.page > name.page + 1) break;
    if ((styleOf(line) === styleOf(name) || line.size > name.size + LARGER_LINE_PT) && mayName(book, line)) break;
    body.push(line);
  }
  return body;
}

function afterGaps(body: readonly BookLine[]): Set<string> {
  return new Set(body.flatMap((line, at) => {
    const above = body[at - 1];
    return above && above.page === line.page && above.column === line.column && line.bbox[1] - above.bbox[3] > PARAGRAPH * line.size ? [styleOf(line)] : [];
  }));
}

const kins = new WeakMap<BoxBook['labels'], Map<string, Kin>>();

export function kinOf(book: BoxBook, name: BookLine | undefined, reach?: number): Kin {
  if (!name || !mayName(book, name)) return NONE;
  let known = kins.get(book.labels);
  if (!known) kins.set(book.labels, known = new Map<string, Kin>());
  const key = `${name.index}:${reach ?? ''}`;
  const kin = known.get(key) ?? gatherKin(book, name, reach);
  known.set(key, kin);
  return kin;
}

function gatherKin(book: BoxBook, name: BookLine, reach?: number): Kin {
  const mine = labelsUnder(book, name, reach);
  const kin = nearestHeadings(book, name).filter((other) => mayName(book, other) && [...labelsUnder(book, other, reach)].filter((label) => mine.has(label)).length >= Math.min(SHARED, mine.size));
  if (mine.size === 0 || kin.length < FEWEST) return NONE;
  const bodies = kin.map((other) => bodyOf(book, other));
  const labels = bodies.map((body) => new Set(body.flatMap((line) => book.labels[line.index] ?? [])));
  const typical = common(labels, GOES_ON);
  const shares = labels.map((own) => (typical.size > 0 ? [...typical].filter((label) => own.has(label)).length / typical.size : 1)).sort((a, b) => a - b);
  return { count: kin.length, styles: common(bodies.map((body) => new Set(body.map(styleOf)))), labels: common(labels), typical, shares, afterGap: common(bodies.map(afterGaps), GOES_ON) };
}
