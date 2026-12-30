import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { isNumber, listOf } from '../store/fileParse';

/**
 * How a square's art is freed from its page, as the draft keeps it: with the user's corrections, in page points, so the
 * cut is found again from the page and no picture of it is kept. A square without it is the page as printed.
 */
export interface CutChoice {
  /** In the order they were made: a later one wins where two meet. */
  readonly marks?: readonly CutMark[];
}

/** A stroke over the page: what lies under it belongs to the figure, or does not. */
export interface CutMark {
  readonly keep: boolean;
  /** Half the stroke's width, in page points. */
  readonly radius: number;
  /** x, y pairs. */
  readonly points: readonly number[];
}

/** The figure freed as it was found, uncorrected. */
export const CUT: CutChoice = Object.freeze({});

/** The farthest place on a page a PDF can have is 14,400 points off; what a file says beyond it is no stroke of a user's. */
const FARTHEST = 14_400;
/** More numbers than hours of brushing leave. A file that holds more was damaged, and would take the window's time. */
const MOST_NUMBERS = 20_000;

const onPage = (value: unknown): value is number => isNumber(value) && Math.abs(value) <= FARTHEST;

function markOf(value: unknown): CutMark | null {
  if (!isPlainRecord(value) || typeof value.keep !== 'boolean' || !onPage(value.radius) || value.radius <= 0) return null;
  const points = listOf(value.points, (each) => (onPage(each) ? each : null));
  return points && points.length >= 2 && points.length % 2 === 0 ? { keep: value.keep, radius: value.radius, points } : null;
}

/** A choice read from a draft's file; marks that are none are left out, and what is no choice at all is the page as printed. */
export function cutChoiceOf(value: unknown): CutChoice | null {
  if (!isPlainRecord(value)) return null;
  const marks = Array.isArray(value.marks) ? value.marks.flatMap((each) => markOf(each) ?? []) : [];
  let numbers = 0;
  const kept = marks.filter(({ points }) => (numbers += points.length) <= MOST_NUMBERS);
  return kept.length > 0 ? { marks: kept } : {};
}

/** What a cut is made from: the same choice cuts the same figure. */
export function cutKey(cut: CutChoice | undefined): string {
  if (!cut) return '';
  const marks = (cut.marks ?? []).map(({ keep, radius, points }) => `${keep ? '+' : '-'}${radius.toFixed(1)}:${points.map((each) => each.toFixed(1)).join(',')}`);
  return `|cut${marks.length > 0 ? `|${marks.join(';')}` : ''}`;
}

/** The choice behind `key`, where it is that of the square `square` stands for, cut out (`square` and then `cutKey`); `null` for any other. */
export function cutOfKey(key: string | undefined, square: string): CutChoice | null {
  const [head, written = ''] = key?.startsWith(square) ? key.slice(square.length + 1).split('|') : [];
  if (head !== 'cut') return null;
  const marks = written.split(';').flatMap((each) => {
    const [radius, points] = each.slice(1).split(':');
    return markOf({ keep: each.startsWith('+'), radius: Number(radius), points: points?.split(',').map(Number) }) ?? [];
  });
  return marks.length > 0 ? { marks } : {};
}
