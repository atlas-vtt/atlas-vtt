import type { Row, Word } from './frameWords';
import type { Gutter } from './gutters';
import { columnGap } from './rowCells';

/**
 * Two halves of running text set closer than columns are. Words stand under each other's gaps by chance in two lines or
 * three, but not in more with this much room; where there is no more room than between two words, what the lines on the
 * right have in common is where they begin.
 */

const ROOM_EM = 0.4;
const LEAST_ROWS = 4;
/** So many lines that begin at one place behind a gap like any other may be a half of their own, and with one more they are. */
const FLUSH_ROWS = 5;
const FLUSH = 1;
const LEAST_EM = 0.15;
/** Fewer words to a side are the cells of a list. */
const LEAST_WORDS = 3;

interface Strip { readonly x0: number; readonly x1: number }

const width = ({ x0, x1 }: Strip): number => x1 - x0;

/** The widest free space with words on both sides that the row leaves within the strip. */
function freeWithin(row: Row, strip: Strip, least: number): Strip | null {
  const free = row.words.slice(1).map((word, at): Strip => ({ x0: Math.max(strip.x0, row.words[at]?.x1 ?? 0), x1: Math.min(strip.x1, word.x0) }));
  const widest = free.reduce<Strip | null>((best, each) => (best && width(best) >= width(each) ? best : each), null);
  return widest && width(widest) >= least * (row.words[0]?.size ?? 9) ? widest : null;
}

const leftOf = (row: Row, { x0 }: Strip): Word[] => row.words.filter((word) => word.x1 <= x0 + 1);
const rightOf = (row: Row, { x1 }: Strip): Word[] => row.words.filter((word) => word.x0 >= x1 - 1);

const isText = (sides: readonly (readonly Word[])[]): boolean =>
  sides.reduce((sum, words) => sum + words.length, 0) >= LEAST_WORDS * sides.length && sides.every((words) => words.some((word) => /\p{L}{2}/u.test(word.text)));

/** The gutter that goes down from this gap of the row, each line leaving at least so much of it free; `flush`: and beginning again where the first does. */
function gutterFrom(rows: readonly Row[], from: number, first: Strip, { least, flush }: { least: number; flush: boolean }): Gutter | null {
  let [strip, to] = [first, from];
  for (let next = rows[to + 1]; next && next.part === rows[from]?.part; next = rows[to + 1]) {
    const free = freeWithin(next, strip, least);
    if (!free || (flush && Math.abs((rightOf(next, free)[0]?.x0 ?? 0) - first.x1) > FLUSH)) break;
    [strip, to] = [free, to + 1];
  }
  const own = rows.slice(from, to + 1);
  const [left, right] = [own.map((row) => leftOf(row, strip)), own.map((row) => rightOf(row, strip))];
  if (own.length < (flush ? FLUSH_ROWS : LEAST_ROWS) || !isText(left) || !isText(right)) return null;
  const guessed = flush && own.length === FLUSH_ROWS;
  // The longer half runs on beside nothing.
  const clear = (row: Row | undefined): boolean => row !== undefined && row.part === rows[from]?.part && leftOf(row, strip).length + rightOf(row, strip).length === row.words.length;
  while (!guessed && clear(rows[to + 1])) to++;
  const [last, beside] = [left[0]?.at(-1), right[0]?.[0]];
  return { ...strip, from, to, edge: last && beside ? strip.x1 - columnGap(last, beside, least) : strip.x0, labelled: false, ...(guessed ? { guessed } : {}) };
}

const longest = (found: readonly Gutter[]): Gutter | null => found.reduce<Gutter | null>((best, each) => (best && best.to - best.from >= each.to - each.from ? best : each), null);

/** The narrow gutter that the most rows leave free; null where there is none that is no accident. */
export function narrowGutterIn(rows: readonly Row[]): Gutter | null {
  const all = (way: { least: number; flush: boolean }): Gutter[] => rows.flatMap((row, at) => row.words.slice(1).flatMap((word, index): Gutter[] => {
    const strip = { x0: row.words[index]?.x1 ?? 0, x1: word.x0 };
    const found = width(strip) >= way.least * word.size ? gutterFrom(rows, at, strip, way) : null;
    return found ? [found] : [];
  }));
  return longest(all({ least: ROOM_EM, flush: false })) ?? longest(all({ least: LEAST_EM, flush: true }));
}
