import type { BookLine } from '../../../detect/detectTypes';
import { kindWords, namingWords, setAlike, settingOf } from './alikeWords';
import { linesInside } from './boxedRecords';
import type { BoxedStatblock, BoxPart } from './boxTypes';
import { pageLines } from './pageLines';

/**
 * What a statblock the user boxed tells of the others of its kind: its first line, how its lines are
 * set, the words that name its values, how far under the name they start, how wide its gaps are and
 * how its end shows. Pure.
 */

export interface Kind {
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

/** Rows to spare where a place is measured by the boxed statblock. */
export const SPARE = 2;
/** Its stats start this many times as far down as the boxed one's at most, and some rows more, or as far as that one is high. */
const FURTHER = 2;
/** Points a line may reach over the column's edge. */
const EDGE = 6;
/** Gaps up to this many text sizes never end a statblock, whatever the boxed one's are. */
const GAP = 2;

export const centre = (line: BookLine): number => (line.bbox[0] + line.bbox[2]) / 2;
const byRow = (a: BookLine, b: BookLine): number => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0];

export function firstOf(lines: readonly BookLine[], part: BoxPart): BookLine | undefined {
  const own = [...linesInside(lines, { parts: [part] })].sort(byRow);
  const [top] = own;
  // Of the lines in the first row the one set largest is its title.
  return top && own.filter((line) => line.bbox[1] < (top.bbox[1] + top.bbox[3]) / 2).reduce((best, line) => (line.size > best.size + 0.5 ? line : best), top);
}

/** The first part, and those over or under it on its page. */
export function sameColumn(parts: readonly BoxPart[]): BoxPart[] {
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
export function widest(gap: number, first: BookLine): number {
  return Math.max(1.5 * gap, GAP * first.size);
}

export function kindsOf(lines: readonly BookLine[], boxed: readonly BoxedStatblock[]): Kind[] {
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
export function column(page: readonly BookLine[], x0: number, x1: number): BookLine[] {
  const over = Math.max(EDGE, 0.15 * (x1 - x0));
  return page.filter((line) => {
    const { bbox: [left, , right] } = line;
    if (!line.text.trim() || left < x0 - over) return false;
    if (Math.abs(left - x0) <= EDGE) return right <= x0 + Math.max(LONG_LINE * (x1 - x0), x1 - x0 + over);
    return centre(line) >= x0 && centre(line) <= x1 && right <= x1 + over;
  }).sort(byRow);
}
