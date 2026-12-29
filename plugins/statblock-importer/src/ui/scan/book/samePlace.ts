import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { numberOf } from '../../../bookSchema/numberText';
import { isSign, signedNumberAt, SIGNS, typedNumber } from '../../../bookSchema/printedNumber';
import type { PrintedPlace } from '../../../bookSchema/schemaTypes';
import { unionRect } from '../../../geometry/rect';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { sameValue } from '../../../scanJob/book/fieldChanges';
import { wordsInside } from './markWords';
import type { PageWord } from './pointWords';

/**
 * Where a number the user typed for a token is printed in its statblock, so that they can have the others take theirs from
 * the same place: typing says a number of one statblock, pointing says a place of all of them. Pure.
 */

/** A word that is a number alone, whatever stands round it: "(+3)", "12,", "4*". */
const ALONE = new RegExp(`^[([]*[${SIGNS}]?\\d+[)\\].,;:*\u2020\u2021]*$`, 'u');

/** The places in the statblock, on the page it begins on, where the number `typed` stands by itself, its sign with it. */
export function placesOfNumber(typed: FieldValue | undefined, statblock: DraftStatblock, words: readonly PageWord[]): PrintedPlace[] {
  const said = typeof typed === 'number' || typeof typed === 'string' ? typedNumber(String(typed)) : '';
  if (!ALONE.test(said)) return [];
  return [...Map.groupBy(wordsInside(words, statblock.page, statblock), (word) => word.line).values()].flatMap((line) => line.flatMap((word, at): PrintedPlace[] => {
    if (!ALONE.test(word.text)) return [];
    const lead = line.slice(0, at).map((each) => `${each.text} `).join('');
    // What the user typed says whether the dash before it is its sign.
    const { value } = signedNumberAt(lead + word.text, lead.length + word.text.search(/\d/), true);
    if (value === null || numberOf(value) !== numberOf(said)) return [];
    const sign = line[at - 1];
    const own = sign && isSign(sign.text) ? unionRect(sign.rect, word.rect) : word.rect;
    return [{ page: statblock.page, rects: [own] }];
  }));
}

/** The user typed the number under `key` here, and nothing was read so. */
export const isTyped = ({ fields, read }: Pick<DraftStatblock, 'fields' | 'read'>, key: string): boolean => fields[key] !== undefined && fields[key] !== null && !sameValue(fields[key], read[key]);
