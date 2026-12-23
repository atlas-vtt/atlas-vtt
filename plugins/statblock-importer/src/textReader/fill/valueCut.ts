import type { FieldType } from '../../atlasModel/statblocks/model/templateTypes';
import { norm } from '../../detect/textNorm';
import { DICE } from '../align/patternReader';

/**
 * A value standing inside a longer text, as a fix showed it there ("13" in "Guard 13 (woven reeds)"):
 * the text after the first `before` (from the start where it is empty) up to the next
 * `after` (to the end where it is empty), and of a number only the number it starts with, unless that counts dice ("4"
 * is no number of "4d8"). A number in a bracket is read only where dice stand before it and it is a whole number and
 * nothing else ("4d8 (21)"); any other bracket is a note on the value, and a number a note gives another value beside
 * ("7 (10 in lair)") is kept as printed, as the reader keeps it. A pattern
 * cannot skip text it does not capture, so a value window is kept beside it. Pure.
 */

export interface ValueCut {
  readonly before: string;
  readonly after: string;
}

const LEADING_NUMBER = /^[+\-−]?\d[\d,]*(?:\.\d+)?(?!\d|\s*d\s*\d)/iu;
const ENDS_IN_DICE = new RegExp(String.raw`(?:^|[^\p{L}\p{N}])${DICE}\s*$`, 'iu');
const WHOLE_NUMBER = /^\d+$/;
const OTHER_VALUE = /^\s*\(\s*[+\-−]?\d[\d,]*\s+\p{L}/u;

/** The value `cut` takes out of `text`; `null` where `before` is not in it or nothing is left. */
export function cutText(text: string, cut: ValueCut, type?: FieldType): string | null {
  const printed = norm(text);
  const start = cut.before ? printed.indexOf(cut.before) : 0;
  if (start < 0) return null;
  const rest = printed.slice(start + cut.before.length);
  const end = cut.after ? rest.indexOf(cut.after) : -1;
  const value = (end >= 0 ? rest.slice(0, end) : rest).trim();
  if (type !== 'number' && type !== 'rating') return value === '' ? null : value;
  if (cut.before === '(' && !(ENDS_IN_DICE.test(printed.slice(0, start)) && WHOLE_NUMBER.test((rest.split(')')[0] ?? '').trim()))) return null;
  const number = LEADING_NUMBER.exec(value)?.[0];
  if (number === undefined) return null;
  const after = printed.slice(start + cut.before.length + rest.indexOf(value) + number.length);
  return OTHER_VALUE.test(after) ? null : number;
}
