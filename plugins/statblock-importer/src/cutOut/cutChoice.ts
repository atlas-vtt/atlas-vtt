import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { isNumber, listOf } from '../store/fileParse';

/**
 * How a square's art is freed from its page, as the draft keeps it: with the user's corrections, in page points, so the
 * cut is found again from the page and no picture of it is kept. A square without it is the page as printed.
 */
export interface CutChoice {
  /** In the order they were made: a later one wins where two meet. */
  readonly marks?: readonly CutMark[];
  /** Off: the ring cuts the figure all round. On where absent, wherever the figure has something to come out with. */
  readonly over?: false;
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

function markOf(value: unknown): CutMark | null {
  if (!isPlainRecord(value) || typeof value.keep !== 'boolean' || !isNumber(value.radius) || value.radius <= 0) return null;
  const points = listOf(value.points, (each) => (isNumber(each) ? each : null));
  return points && points.length >= 2 && points.length % 2 === 0 ? { keep: value.keep, radius: value.radius, points } : null;
}

/** A choice read from a draft's file; marks that are none are left out, and what is no choice at all is the page as printed. */
export function cutChoiceOf(value: unknown): CutChoice | null {
  if (!isPlainRecord(value)) return null;
  const marks = Array.isArray(value.marks) ? value.marks.flatMap((each) => markOf(each) ?? []) : [];
  return { ...(marks.length > 0 ? { marks } : {}), ...(value.over === false ? { over: false as const } : {}) };
}

/** What a cut is made from: the same choice cuts the same figure. */
export function cutKey(cut: CutChoice | undefined): string {
  if (!cut) return '';
  const marks = (cut.marks ?? []).map(({ keep, radius, points }) => `${keep ? '+' : '-'}${radius.toFixed(1)}:${points.map((each) => each.toFixed(1)).join(',')}`);
  return `|cut${cut.over === false ? '|in' : ''}${marks.length > 0 ? `|${marks.join(';')}` : ''}`;
}
