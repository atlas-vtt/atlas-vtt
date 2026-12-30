import { openingNumber, type PrintedNumber } from './printedNumber';

/** Numbers and dice as books print them. */

const DICE = /(\d*)d(\d+)(?:\s*([+\u2212\u2013-])\s*(\d+))?/i;

export const hasNumber = (text: string): boolean => /\d/.test(text);

/** A number with an ASCII sign. */
export const numberOf = (text: string): number => Number(text.replace(/[\u2010\u2011\u2212\u2013]/, '-').replace(/\s/g, ''));

const withoutBrackets = (text: string): string => text.replace(/\([^()]*\)|\[[^[\]]*\]/g, ' ');

/**
 * The one number or dice a value says: what it opens with, where nothing outside its brackets is a number
 * too ("13 (3d8)", "17 natural", "3, immune to fire"); none for "16 with a shield, else 14", "8/12", "as leather".
 * `label`: what the line prints before the value.
 */
export function onlyNumber(value: string, label = ''): PrintedNumber {
  const read = openingNumber(value, label);
  if (read.value === null) return read;
  const text = value.trim();
  // The number as it is printed, spaces and all.
  const printed = [...read.value].reduce((from, char) => text.indexOf(char, from) + 1, 0);
  const rest = text.slice(printed);
  return /^[\d./,]*\d/.test(rest) || hasNumber(withoutBrackets(rest)) || /^[/+\u2212\u2013]/.test(withoutBrackets(rest)) ? { value: null, doubt: null } : read;
}

/** What the dice of a text come to on average, rounded down as books print it; null for a text without dice. */
export function averageOf(text: string): number | null {
  const match = DICE.exec(text);
  if (!match) return null;
  const [, count, sides, sign, more] = match;
  const bonus = more === undefined ? 0 : numberOf(`${sign === '+' ? '' : '-'}${more}`);
  return Math.floor((Number(count || 1) * (Number(sides) + 1)) / 2) + bonus;
}
