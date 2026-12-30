import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { isNumber, listOf } from '../store/fileParse';

/**
 * How a square's art is freed from its page, as the draft keeps it: with the user's corrections, in page points, so the
 * cut is found again from the page and no picture of it is kept. A square without it is the page as printed.
 */
export interface CutChoice {
  /** Where the figure was pointed at, for a square made so. The square alone may show another one better. */
  readonly at?: CutPlace;
  /** In the order they were made: a later one wins where two meet. */
  readonly marks?: readonly CutMark[];
}

/** What was asked when the figure was found (`FrameFinder.frameAt`): asked again, it finds the same. In page points. */
export interface CutPlace {
  readonly x: number;
  readonly y: number;
  readonly turn?: number;
  readonly told?: boolean;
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

/** Nobody asks for another reading of one place this often. */
const MOST_TURNS = 1000;

function placeOf(value: unknown): CutPlace | null {
  if (!isPlainRecord(value)) return null;
  const { x, y, turn, told } = value;
  if (!onPage(x) || !onPage(y)) return null;
  return { x, y, ...(isNumber(turn) && Number.isInteger(turn) && turn > 0 && turn <= MOST_TURNS ? { turn } : {}), ...(told === true ? { told } : {}) };
}

/** A choice of these strokes, as many of them as a draft keeps, and of the place pointed at where there is one. */
export function cutWith(at: CutPlace | null | undefined, marks: readonly CutMark[]): CutChoice {
  let numbers = 0;
  const kept = marks.filter(({ points }) => (numbers += points.length) <= MOST_NUMBERS);
  return { ...(at ? { at } : {}), ...(kept.length > 0 ? { marks: kept } : {}) };
}

/** A choice read from a draft's file; marks that are none are left out, and what is no choice at all is the page as printed. */
export function cutChoiceOf(value: unknown): CutChoice | null {
  if (!isPlainRecord(value)) return null;
  const marks = Array.isArray(value.marks) ? value.marks.flatMap((each) => markOf(each) ?? []) : [];
  return cutWith(placeOf(value.at), marks);
}

const tenths = (value: number): number => Math.round(value * 10) / 10;

/** The place as every name of it says it, and as it is asked for: the same name finds the same figure. */
export const placeAsked = ({ x, y, turn = 0, told = false }: CutPlace): Required<CutPlace> => ({ x: tenths(x), y: tenths(y), turn, told });

export function placeKey(at: CutPlace): string {
  const { x, y, turn, told } = placeAsked(at);
  return `@${x.toFixed(1)},${y.toFixed(1)},${turn}${told ? ',told' : ''}`;
}

/** What a cut is made from: the same choice cuts the same figure. */
export function cutKey(cut: CutChoice | undefined): string {
  if (!cut) return '';
  const marks = (cut.marks ?? []).map(({ keep, radius, points }) => `${keep ? '+' : '-'}${radius.toFixed(1)}:${points.map((each) => each.toFixed(1)).join(',')}`);
  return `|cut${cut.at ? placeKey(cut.at) : ''}${marks.length > 0 ? `|${marks.join(';')}` : ''}`;
}

/** The choice behind `key`, where it is that of the square `square` stands for, cut out (`square` and then `cutKey`); `null` for any other. */
export function cutOfKey(key: string | undefined, square: string): CutChoice | null {
  const [head, written = ''] = key?.startsWith(square) ? key.slice(square.length + 1).split('|') : [];
  const [kind, asked] = head?.split('@') ?? [];
  if (kind !== 'cut') return null;
  const [x, y, turn, told] = asked?.split(',') ?? [];
  const marks = written.split(';').flatMap((each) => {
    const [radius, points] = each.slice(1).split(':');
    return markOf({ keep: each.startsWith('+'), radius: Number(radius), points: points?.split(',').map(Number) }) ?? [];
  });
  return cutWith(asked ? placeOf({ x: Number(x), y: Number(y), turn: Number(turn), told: told !== undefined }) : null, marks);
}
