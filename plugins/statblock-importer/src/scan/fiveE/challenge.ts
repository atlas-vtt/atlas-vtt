import type { ScanFlag } from '../scanTypes';
import { NO_LOOK, type Look } from './looks';

/** The experience points each challenge rating is worth: the two are printed side by side and check each other. */
const XP_BY_CR: ReadonlyMap<string, number> = new Map([
  ['0', 10], ['1/8', 25], ['1/4', 50], ['1/2', 100], ['1', 200], ['2', 450], ['3', 700], ['4', 1100], ['5', 1800], ['6', 2300],
  ['7', 2900], ['8', 3900], ['9', 5000], ['10', 5900], ['11', 7200], ['12', 8400], ['13', 10000], ['14', 11500], ['15', 13000],
  ['16', 15000], ['17', 18000], ['18', 20000], ['19', 22000], ['20', 25000], ['21', 33000], ['22', 41000], ['23', 50000],
  ['24', 62000], ['25', 75000], ['26', 90000], ['27', 105000], ['28', 120000], ['29', 135000], ['30', 155000],
]);

export interface ChallengeReading {
  /** The rating ("1/4", "12", "None"), or what was read in its place; null when the line is empty. */
  readonly cr: string | null;
  /** The proficiency bonus the rating gives, else the printed one. */
  readonly proficiency: number | null;
  readonly flags: ScanFlag[];
}

function proficiencyOf(cr: string): number | null {
  const rating = cr.includes('/') ? 0 : Number(cr);
  return Number.isFinite(rating) ? 2 + Math.floor(Math.max(0, rating - 1) / 4) : null;
}

/** A creature of rating 0 that is no threat is worth no experience points: "0 (XP 0 or 10)", "0 (XP 0)". */
function isWorth(cr: string, xp: number): boolean {
  return XP_BY_CR.get(cr) === xp || (cr === '0' && xp === 0);
}

/** Second looks at the three numbers of a challenge line. */
export interface ChallengeLooks {
  readonly rating: Look;
  readonly xp: Look;
  readonly bonus: Look;
}

const NO_LOOKS: ChallengeLooks = { rating: NO_LOOK, xp: NO_LOOK, bonus: NO_LOOK };
/** What a second look may read for each number: "12" or "1/4", "8,400", "+4". */
const SEEN = { rating: /^(?:\d{1,2}|1\/[248])$/, xp: /^\d{1,3}(?:[,.]?\d{3})?$/, bonus: /^\+?\d$/ } as const;
/** The experience points and the proficiency bonus as the line prints them: "XP 8,400", "PB +4". */
const PRINTED_XP = /XP\s*([\d,. ]+)/i;
const PRINTED_BONUS = /PB\s*\+?\s*(\d+)/i;

/** "12 (XP 8,400; PB +4)": the rating, held to its experience points and its proficiency bonus. */
function challengeOf(text: string): ChallengeReading {
  const flags: ScanFlag[] = [];
  const first = /^(\S+)\s*(.*)$/.exec(text.trim())?.[1];
  if (/^n[o0]ne$/i.test(first ?? '')) return { cr: 'None', proficiency: null, flags };
  let cr = (first ?? '').replace(/[lI|]/g, '1').replace(/[Oo]/g, '0')
    .replace(/^1[\\/I1l]?([248])$/, (all: string, part: string) => (all.length > 1 && /[\\/]/.test(all) ? `1/${part}` : all));
  const xpMatch = PRINTED_XP.exec(text);
  const bonusMatch = PRINTED_BONUS.exec(text);
  const xp = xpMatch ? Number((xpMatch[1] ?? '').replace(/[^\d]/g, '')) : null;
  const byXp = xp !== null ? [...XP_BY_CR.keys()].find((rating) => XP_BY_CR.get(rating) === xp) : undefined;
  if (/^\(?XP/i.test(cr)) cr = '';
  if (!XP_BY_CR.has(cr)) {
    if (byXp) cr = byXp;
    else flags.push('cr-unread');
  } else if (xp !== null && !isWorth(cr, xp)) {
    if (byXp && (/^1?[\\/]?[248]$/.test(first ?? '') || byXp.replace('/', '') === cr)) cr = byXp;
    else flags.push('cr-xp-differ');
  }
  const printedBonus = bonusMatch ? Number(bonusMatch[1]) : null;
  const proficiency = XP_BY_CR.has(cr) ? proficiencyOf(cr) : printedBonus;
  if (printedBonus !== null && proficiency !== null && printedBonus !== proficiency) flags.push('pb-differs');
  return { cr: XP_BY_CR.has(cr) ? cr : (first ?? null), proficiency, flags };
}

/** A look's reading of one number, where it is the kind of number that stands there. */
function seen(look: Look, shape: RegExp): string | null {
  const text = (look() ?? '').replace(/[\s()]/g, '').replace(/[,.]+$/, '');
  return shape.test(text) ? text : null;
}

/** The readings there are of one number: the first, the second look's, or the one "none" where neither read it. */
function readings(first: string | null, second: string | null): (string | null)[] {
  const read = [first, second].filter((text) => text !== null);
  return read.length ? [...new Set(read)] : [null];
}

/**
 * The challenge line; where its numbers do not agree, each is looked at again. Every way of taking
 * a number as first read or as the second look read it is tried, and where all the ways that agree
 * give one rating, that is the rating, without a flag.
 */
export function readChallenge(text: string, looks: ChallengeLooks = NO_LOOKS): ChallengeReading {
  const own = challengeOf(text);
  if (!own.flags.length) return own;
  const ratings = readings(/^(\S+)/.exec(text.trim())?.[1] ?? null, seen(looks.rating, SEEN.rating));
  const points = readings(PRINTED_XP.exec(text)?.[1]?.trim() ?? null, seen(looks.xp, SEEN.xp));
  const bonuses = readings(PRINTED_BONUS.exec(text)?.[1] ?? null, seen(looks.bonus, SEEN.bonus)?.replace('+', '') ?? null);
  const agreed: ChallengeReading[] = [];
  for (const rating of ratings) {
    if (rating === null) continue;
    for (const xp of points) {
      for (const bonus of bonuses) {
        const reading = challengeOf(`${rating} (${xp === null ? '' : `XP ${xp}`}${bonus === null ? '' : `; PB +${bonus}`})`);
        if (!reading.flags.length && reading.cr !== null) agreed.push(reading);
      }
    }
  }
  const [one] = agreed;
  return one && agreed.every((reading) => reading.cr === one.cr) ? one : own;
}
