/**
 * The number that stands at a place of a printed line, with the sign printed before it. Every number a token takes goes
 * through here, read, pointed at, carried or typed, so none loses its sign on one way and keeps it on another. A dash is
 * a sign only where it can be nothing else: "10 - 1" and "3-5" may be a range, "Armour - 1" a dash between a name and
 * its value, and there the number is open.
 */

export interface PrintedNumber {
  /** The number or dice with its sign, without spaces; `null` where it is open. */
  readonly value: string | null;
  readonly doubt: string | null;
}

export const SIGN_UNCLEAR = 'the sign before it is unclear';

/** Hyphens and dashes a minus is printed as; the last is for the end of a character class. */
const DASHES = '\\u2010\\u2011\\u2013-';
const MINUS = '\u2212';
/** For a character class: every sign a number is printed with. */
export const SIGNS = `+${MINUS}${DASHES}`;
const DICE = '\\d*d\\d+';
/** Dice go on with what is added to them, a number with dice added to it. */
const NUMBER = new RegExp(`^(?:${DICE}(?:\\s?[${SIGNS}]\\s?\\d+(?![\\dd]))?|\\d+\\s?[${SIGNS}]\\s?${DICE}|\\d+)`, 'i');
const RANGE_BEHIND = new RegExp(`^\\d+[${MINUS}${DASHES}]\\d`);
/** A sign, or a mark that may stand for one, before a number, and the space between them. */
const BEFORE = new RegExp(`([${SIGNS.slice(0, -1)}\u00b1-]|\u2014(?=$))(\\s*)$`);
const ENDS_IN_DICE = new RegExp(`(?:^|[^\\p{L}])${DICE}$`, 'iu');
/** After these a dash can only open a number. */
const OPENS = /[([{:=/]$/;

const found = (text: string): PrintedNumber => ({ value: text.replace(/\s/g, ''), doubt: null });
const OPEN: PrintedNumber = { value: null, doubt: SIGN_UNCLEAR };

/** Whether the dash `sign` that stands before a number, `space` between them, is its minus; `lead` is what the line prints before the dash. */
function isMinus(sign: string, space: string, lead: string): boolean {
  const printed = lead.trimEnd();
  if (ENDS_IN_DICE.test(printed) || OPENS.test(printed)) return true;
  // Set to its number and apart from what stands before it, as after a comma, no dash is another's.
  if (space === '' && (printed !== lead || printed === '' || /[,;|]$/.test(printed))) return true;
  return sign === MINUS && !/\d$/.test(printed);
}

/** The number whose first figure (or a die's "d") is at `at` of `text`. `withSign`: the user marked the sign with it. */
export function signedNumberAt(text: string, at: number, withSign = false): PrintedNumber {
  const [number = ''] = NUMBER.exec(text.slice(at)) ?? [];
  if (number === '') return { value: null, doubt: null };
  if (RANGE_BEHIND.test(text.slice(at)) && !new RegExp(DICE, 'i').test(number)) return OPEN;
  const [whole = '', sign = '', space = ''] = BEFORE.exec(text.slice(0, at)) ?? [];
  if (sign === '' || sign === '+') return found(`${sign}${number}`);
  if (sign === '\u00b1' || sign === '\u2014') return OPEN;
  return withSign || isMinus(sign, space, text.slice(0, at - whole.length)) ? found(`${sign}${number}`) : OPEN;
}

const OPENING = new RegExp(`^[${SIGNS.slice(0, -1)}\u00b1\u2014-]?\\s*(?=${DICE}|\\d)`, 'i');

/** Where the number begins that a value opens with, its sign passed over; `null` where it opens with something else. */
export function opensAt(value: string): number | null {
  const lead = OPENING.exec(value);
  return lead ? lead[0].length : null;
}

/** The number a value opens with, whatever follows it; `label` is what the line prints before the value. */
export function openingNumber(value: string, label = ''): PrintedNumber {
  const [text, before] = [value.trim(), label === '' ? '' : `${label} `];
  const at = opensAt(text);
  return at === null ? { value: null, doubt: null } : signedNumberAt(before + text, before.length + at);
}

/** A number typed, dice and signs as typed, without the spaces in it; any other text as it is. */
export function typedNumber(text: string): string {
  const said = text.trim();
  const at = opensAt(said);
  const [number = ''] = at === null ? [] : NUMBER.exec(said.slice(at)) ?? [];
  return number !== '' && at !== null && at + number.length === said.length ? said.replace(/\s/g, '') : said;
}

const EACH = new RegExp(`[${SIGNS}]?\\s?\\d+`, 'g');

/** Every number of a text in its order with the sign right before it, any dash for a minus. */
export const numbersIn = (text: string): string[] => (text.match(EACH) ?? []).map((number) => number.replace(/\s/g, '').replace(/^[^+\d]/, '-'));

/** A sign alone, as a line prints it apart from its number. */
export const isSign = (text: string): boolean => new RegExp(`^[${SIGNS}]$`).test(text);
export const isDice = (text: string): boolean => new RegExp(`^${DICE}$`, 'i').test(text);
