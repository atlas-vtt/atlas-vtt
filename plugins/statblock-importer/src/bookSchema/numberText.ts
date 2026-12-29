/** Numbers and dice as books print them. */

const SIGN = '[+\\u2212\\u2013-]';
/** A whole number or dice that open a text: "13", "+2", "2d8+3", "24+2d8", "-d4". */
const OPENING = new RegExp(`^(${SIGN}?(?:\\d*d\\d+(?:\\s?${SIGN}\\s?\\d+)?|\\d+\\s?${SIGN}\\s?\\d*d\\d+|\\d+))(?![\\d./,]*\\d)`, 'i');
const DICE = /(\d*)d(\d+)(?:\s*([+\u2212\u2013-])\s*(\d+))?/i;

export const hasNumber = (text: string): boolean => /\d/.test(text);

/** A number with an ASCII sign. */
export const numberOf = (text: string): number => Number(text.replace(/[\u2212\u2013]/, '-').replace(/\s/g, ''));

const withoutBrackets = (text: string): string => text.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ');

/** The number or dice a value opens with, whatever follows. */
export const openingNumber = (text: string): string | null => /^[+\u2212\u2013-]?(?:\d*d\d+|\d+)/i.exec(text.trim())?.[0] ?? null;

/**
 * The one number or dice a value says: what it opens with, where nothing outside its brackets is a number
 * too ("13 (3d8)", "17 natural", "3, immune to fire"); null for "16 with a shield, else 14", "8/12", "as leather".
 */
export function oneNumber(text: string): string | null {
  const match = OPENING.exec(text.trim());
  if (!match?.[1]) return null;
  const rest = withoutBrackets(text.trim().slice(match[0].length));
  return hasNumber(rest) || /^[/+\u2212\u2013]/.test(rest) ? null : match[1].replace(/\s/g, '');
}

/** What the dice of a text come to on average, rounded down as books print it; null for a text without dice. */
export function averageOf(text: string): number | null {
  const match = DICE.exec(text);
  if (!match) return null;
  const [, count, sides, sign, more] = match;
  const bonus = more === undefined ? 0 : numberOf(`${sign === '+' ? '' : '-'}${more}`);
  return Math.floor((Number(count || 1) * (Number(sides) + 1)) / 2) + bonus;
}
