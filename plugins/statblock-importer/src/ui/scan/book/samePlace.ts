import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import type { PrintedPlace } from '../../../bookSchema/schemaTypes';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { sameValue } from '../../../scanJob/book/fieldChanges';
import { wordsInside } from './markWords';
import type { PageWord } from './pointWords';

/**
 * Where a number the user typed for a token is printed in its statblock, so that they can have the others take theirs from
 * the same place: typing says a number of one statblock, pointing says a place of all of them. Pure.
 */

/** A word that is a number alone, whatever stands round it: "(+3)", "12,", "4*". */
const NUMBER = /^[([]*([+\u2212\u2013-]?)(\d+)[)\].,;:*\u2020\u2021]*$/u;
const MINUS = /^[\u2212\u2013-]$/;

function numberIn(text: string): number | null {
  const [, sign = '', digits] = NUMBER.exec(text.trim()) ?? [];
  return digits === undefined ? null : Number(digits) * (MINUS.test(sign) ? -1 : 1);
}

/** The places in the statblock, on the page it begins on, where the number `typed` stands by itself. */
export function placesOfNumber(typed: FieldValue | undefined, statblock: DraftStatblock, words: readonly PageWord[]): PrintedPlace[] {
  const number = typeof typed === 'number' || typeof typed === 'string' ? numberIn(String(typed)) : null;
  if (number === null) return [];
  const own = wordsInside(words, statblock.page, statblock);
  return own.flatMap((word, at) => {
    const before = own[at - 1];
    // "d10 - 1" says no 1.
    const isLess = before?.line === word.line && MINUS.test(before.text);
    return numberIn(word.text) === number && !isLess ? [{ page: statblock.page, rects: [word.rect] }] : [];
  });
}

/** The user typed the number under `key` here, and nothing was read so. */
export const isTyped = ({ fields, read }: Pick<DraftStatblock, 'fields' | 'read'>, key: string): boolean => fields[key] !== undefined && fields[key] !== null && !sameValue(fields[key], read[key]);
