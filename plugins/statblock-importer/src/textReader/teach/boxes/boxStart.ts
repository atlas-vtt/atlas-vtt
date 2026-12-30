import type { BookLine } from '../../../detect/detectTypes';
import { nameLike } from '../../../detect/nameLines';
import { normKey } from '../../../detect/textNorm';
import { LOOKAHEAD } from '../../../rules/thresholds';
import type { BoxBook } from './boxTypes';
import type { BoxColumn, TextRow } from './boxRows';

/**
 * Where a statblock starts near the top of a box drawn over it. A book sets its creatures' names in
 * one look, and a name is followed by the labels the boxed text holds; so the row that starts the
 * statblock is the one near the box's top whose look starts such text again and again, else the one
 * set as a heading over the rows under it. How far a row lies from the edge the user drew counts
 * against it, and a box whose first row is already the best start keeps it. Pure.
 */

/** Rows this share of the box's height off its edge, or this many lines, may still be its first or last. */
export const REACH_SHARE = 0.28;
export const REACH_LINES = 3;

export function boldOf(line: BookLine): boolean {
  return line.spans.find((span) => !span.symbol && span.text.trim())?.bold ?? false;
}

/** How a line is set: its look and whether it opens bold. */
export function styleOf(line: BookLine): string {
  return `${line.look}|${boldOf(line) ? 'b' : ''}`;
}

/** The line reads as a heading. One larger than the text under it may open with a mark (an arrow, a bullet); a list's items never are. */
export function isHeading(book: BoxBook, line: BookLine): boolean {
  const next = book.lines[line.index + 1];
  const marked = line.bullet && next !== undefined && line.size > next.size + 1;
  return nameLike(book.lines, marked ? { ...line, bullet: false } : line, book.labels[line.index] ?? []);
}

/** `a` is set to head `b`: larger, or bold where `b` is not, or in a face or colour of its own at no smaller size. */
export function heads(a: BookLine, b: BookLine): boolean {
  if (Math.abs(a.size - b.size) >= 0.25) return a.size > b.size;
  return boldOf(a) !== boldOf(b) ? boldOf(a) : a.look !== b.look;
}

type Under = Map<string, ReadonlySet<string>>;
const under = new WeakMap<BoxBook['labels'], Under>();

/** The labels within `reach` lines under a name, on its page (a far reach goes on to the next one), before the next heading set as it is. */
export function labelsUnder(book: BoxBook, line: BookLine, reach = LOOKAHEAD): ReadonlySet<string> {
  let known = under.get(book.labels);
  if (!known) under.set(book.labels, known = new Map<string, ReadonlySet<string>>());
  const key = `${line.index}:${reach}`;
  const kept = known.get(key);
  if (kept) return kept;
  const last = line.page + (reach > LOOKAHEAD ? 1 : 0);
  const style = styleOf(line);
  const found = new Set<string>();
  for (let at = line.index + 1; at <= line.index + reach; at++) {
    const next = book.lines[at];
    if (!next || next.page > last || (at > line.index + 1 && styleOf(next) === style && isHeading(book, next))) break;
    for (const label of book.labels[at] ?? []) found.add(label);
  }
  known.set(key, found);
  return found;
}

const styles = new WeakMap<readonly BookLine[], ReadonlyMap<string, readonly BookLine[]>>();

/** Every heading-like line of the Book by its style. */
function headingsByStyle(book: BoxBook): ReadonlyMap<string, readonly BookLine[]> {
  const known = styles.get(book.lines);
  if (known) return known;
  const made = new Map<string, BookLine[]>();
  for (const line of book.lines) {
    if (!isHeading(book, line)) continue;
    const key = styleOf(line);
    const own = made.get(key);
    if (own) own.push(line);
    else made.set(key, [line]);
  }
  styles.set(book.lines, made);
  return made;
}

/** The headings of a style asked, the nearest in the Book: a style may head other things in other chapters. */
const ASKED = 40;
/** Labels a start shares with the boxed text, where that holds as many. */
export const SHARED = 2;

const texts = new WeakMap<readonly BookLine[], ReadonlyMap<string, number>>();

/** How often the Book prints each heading, by its style and words. */
function printed(book: BoxBook): ReadonlyMap<string, number> {
  const known = texts.get(book.lines);
  if (known) return known;
  const counts = new Map<string, number>();
  for (const [style, lines] of headingsByStyle(book)) for (const line of lines) counts.set(`${style}|${normKey(line.text)}`, (counts.get(`${style}|${normKey(line.text)}`) ?? 0) + 1);
  texts.set(book.lines, counts);
  return counts;
}

/** A heading the Book prints word for word this many times names a section, not a creature. */
const PRINTED_AGAIN = 3;

/** The line may be a statblock's name: a heading, and none the Book prints again and again in that style. */
export function mayName(book: BoxBook, line: BookLine): boolean {
  if (!isHeading(book, line)) return false;
  return (printed(book).get(`${styleOf(line)}|${normKey(line.text)}`) ?? 0) < PRINTED_AGAIN;
}

/** The other headings in a heading's style, the nearest in the Book first. */
export function nearestHeadings(book: BoxBook, line: BookLine): BookLine[] {
  const all = headingsByStyle(book).get(styleOf(line)) ?? [];
  const after = all.findIndex((other) => other.index >= line.index);
  const at = after < 0 ? all.length : after;
  return all.slice(Math.max(0, at - ASKED), at + ASKED + 1).filter((other) => other !== line).sort((a, b) => Math.abs(a.index - line.index) - Math.abs(b.index - line.index)).slice(0, ASKED);
}

/** How often the lines set as `line` start text with the labels of `labels`: 0 to 1, and 0 where nothing but it does. */
export function startsOften(book: BoxBook, line: BookLine, labels: ReadonlySet<string>): number {
  if (labels.size === 0) return 0;
  const others = nearestHeadings(book, line);
  const need = Math.min(SHARED, labels.size);
  const hits = others.filter((other) => [...labelsUnder(book, other)].filter((label) => labels.has(label)).length >= need).length;
  return hits === 0 ? 0 : hits / others.length;
}

export function rowSize(row: TextRow | undefined): number {
  return Math.max(1, ...(row?.lines ?? []).map((line) => line.size));
}

/** The gap over a row, in the size of its text. */
export function gapOver(rows: readonly TextRow[], at: number): number {
  const above = rows[at - 1];
  const row = rows[at];
  return above && row ? (row.box[1] - above.box[3]) / rowSize(row) : Infinity;
}

export function reachOf(top: number, bottom: number, size: number): number {
  return Math.max(REACH_SHARE * (bottom - top), REACH_LINES * size);
}

/** How well a row starts a statblock whose text holds `labels`. */
function startScore(book: BoxBook, column: BoxColumn, at: number, labels: ReadonlySet<string>): number {
  const first = column.rows[at]?.lines[0];
  const next = column.rows[at + 1]?.lines[0];
  if (!first) return 0;
  const container = first.container !== null && column.rows[at - 1]?.lines[0]?.container !== first.container ? 1 : 0;
  if (!mayName(book, first)) return container;
  const often = startsOften(book, first, labels);
  const over = next && heads(first, next) ? 1 : 0;
  const apart = Math.min(1, Math.max(0, gapOver(column.rows, at)));
  return container + 0.5 + 3 * often + over + 0.5 * apart;
}

/** A gap wider than this, in text sizes, parts two paragraphs. */
export const PARAGRAPH = 0.6;

/** Row `at` goes on with the paragraph of the row over it. */
export function sameParagraph(rows: readonly TextRow[], at: number): boolean {
  const above = rows[at - 1];
  const row = rows[at];
  return above !== undefined && row !== undefined && gapOver(rows, at) <= PARAGRAPH && row.lines.some((line) => above.lines.some((other) => other.block === line.block && other.region === line.region));
}

/** What a row a whole reach away from the box's edge loses. */
const FAR = 1.5;
/** What the first row in the box gains where the edge the user drew cuts no text: they put it there. */
const DRAWN = 1;

/** Rows a careful user takes in by mistake over a name. */
const LINES_ABOVE = 2;

/** Line boxes reach into each other where a book sets its lines tight or askew; an edge cuts a row only within this middle share of its height. */
const MIDDLE = 0.2;

/** An edge at `y` runs between two rows, through neither. */
export function clean(rows: readonly TextRow[], y: number): boolean {
  return rows.every(({ box }) => Math.abs((box[1] + box[3]) / 2 - y) >= (MIDDLE / 2) * (box[3] - box[1]));
}

/** The row over `at` is an upper line of the same title: a heading of its size set tight over it. */
function headsOn(book: BoxBook, rows: readonly TextRow[], at: number): boolean {
  const above = rows[at - 1]?.lines[0];
  const line = rows[at]?.lines[0];
  return above !== undefined && line !== undefined && mayName(book, line) && gapOver(rows, at) <= PARAGRAPH && Math.abs(above.size - line.size) < 0.25 && boldOf(above) === boldOf(line) && isHeading(book, above);
}

/** A heading over a chapter or a group is set in its style this many times less often than the names under it. */
const RARER = 1.5;

/** The heading `over` is a name with `under` as its second line, not a chapter's over a name: it heads it, and the Book prints about as many of the one as of the other. */
function headsAlone(book: BoxBook, over: BookLine, under: BookLine | undefined): boolean {
  if (!under || over.size <= under.size || !mayName(book, over) || !mayName(book, under)) return false;
  const count = (line: BookLine): number => (headingsByStyle(book).get(styleOf(line)) ?? []).filter((other) => mayName(book, other)).length;
  return count(under) < RARER * count(over);
}

/** The row over `at` is the name `at` is a second line to: a heading set to head it, tight over it. */
function titleOver(book: BoxBook, rows: readonly TextRow[], at: number): boolean {
  const above = rows[at - 1]?.lines[0];
  const line = rows[at]?.lines[0];
  return above !== undefined && line !== undefined && isHeading(book, line) && mayName(book, above) && gapOver(rows, at) <= PARAGRAPH && heads(above, line);
}

/** The row the statblock in a box from `top` to `bottom` starts at. */
export function startRow(book: BoxBook, column: BoxColumn, top: number, bottom: number): number {
  const { rows, from, to } = column;
  const labels = new Set(rows.slice(from, to + 1).flatMap((row) => row.lines.flatMap((line) => book.labels[line.index] ?? [])));
  const reach = reachOf(top, bottom, rowSize(rows[from]));
  const first = rows[from]?.lines[0];
  const runsOn = first !== undefined && !mayName(book, first) && gapOver(rows, from) <= PARAGRAPH;
  const kept = clean(rows, top) && !runsOn;
  const drawn = kept ? DRAWN : 0;
  /** The first row drawn heads everything set tight under it: only a gap parts it from a better start. */
  const parted = rows.findIndex((_, at) => at > from && gapOver(rows, at) > PARAGRAPH);
  let best = from;
  let most = -Infinity;
  rows.forEach((row, at) => {
    if (at > from && first && headsAlone(book, first, row.lines[0])) return;
    const off = Math.abs(row.box[1] - top);
    if ((off > reach && at !== from + 1) || at > to || (kept && at > from && (parted < 0 || at < parted || at > from + LINES_ABOVE))) return;
    const score = startScore(book, column, at, labels) + (at === from ? drawn : 0) - FAR * Math.min(1, off / reach);
    if (score > most) {
      best = at;
      most = score;
    }
  });
  while (best > 0 && (headsOn(book, rows, best) || (!kept && titleOver(book, rows, best)))) best--;
  return best;
}
