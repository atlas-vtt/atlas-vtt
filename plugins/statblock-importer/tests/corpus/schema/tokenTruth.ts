import type { TokenRole } from '../../../src/bookSchema/schemaTypes';
import { accepted } from '../unknownScore';
import type { UnknownStatblock } from '../unknownTruth';
import { plain } from './measure';

/** The truth of the numbers a token takes, and what a reading made of them. */

export const CHECKED_ROLES = ['hit-points', 'armour', 'initiative'] as const satisfies readonly TokenRole[];

/** The truth's keys for each role, the one that holds the number first. */
export const ROLE_KEYS: Readonly<Record<TokenRole, readonly string[]>> = {
  'hit-points': ['hp', 'hits_total', 'health', 'sdp'],
  armour: ['armor_points', 'ac', 'armor', 'defense_class'],
  initiative: ['initiative'],
  level: ['level', 'cr', 'hit_dice'],
  size: ['size'],
};

/** What each statblock's token takes for the role, as read; null where nothing is given. */
export type TokenRead = Partial<Record<TokenRole, { readonly value: string | null; readonly doubted: boolean }>>;
export type TokenVerdict = 'right' | 'empty' | 'silent' | 'doubted' | 'none';

/** The number or dice a text opens with, its sign kept; null where it opens with none. */
export function numberIn(text: string): string | null {
  return /[+-]?\d*d?\d+/i.exec(plain(text))?.[0]?.replace(/^\+/, '') ?? null;
}

/** `none`: nothing to give and nothing given, because the book prints no number there; a value there is as wrong as another number. */
export function tokenVerdict(role: TokenRole, truth: UnknownStatblock, read: TokenRead): TokenVerdict {
  const key = ROLE_KEYS[role].find((each) => each in truth.fields || each in truth.anyOf);
  const given = read[role];
  const value = given?.value ?? null;
  if (key === undefined) return 'none';
  const wanted = accepted(truth, key).map((each) => numberIn(String(each)));
  if (value === null) return wanted.every((each) => each === null) ? 'none' : 'empty';
  if (wanted.some((each) => each !== null && each === numberIn(value))) return 'right';
  return given?.doubted ? 'doubted' : 'silent';
}
