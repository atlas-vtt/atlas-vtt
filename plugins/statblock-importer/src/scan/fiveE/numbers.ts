/** The letters and marks a recogniser writes where a digit is printed. */
const DIGIT_FIX: Readonly<Record<string, string>> = {
  '&': '8', l: '1', I: '1', '|': '1', ']': '1', '!': '1', i: '1', O: '0', o: '0', Q: '0', D: '0', S: '5', s: '5', Z: '2', z: '2', B: '8', g: '9', q: '9', b: '6', G: '6', T: '7', A: '4',
};

/** Digits that are read for each other. */
const LOOKALIKE: Readonly<Record<string, readonly number[]>> = {
  1: [7, 4], 7: [1, 2], 3: [8, 9, 5], 8: [3, 0, 6, 5], 9: [3, 0], 5: [6, 8, 3], 6: [5, 8, 0], 0: [8, 6, 9], 2: [7], 4: [1],
};

/** Everything a minus sign is read as. */
const MINUS = /[-\u2014\u2013\u2212=~\u00ab_\u2012]/;

/** A number as read, with its sign where one stands before it (0: none read). */
export interface SignedNumber {
  readonly sign: -1 | 0 | 1;
  readonly n: number;
}

/** What a printed number may have been: as read, or with one digit taken for a look-alike. */
export interface NumberToken extends SignedNumber {
  /** The digits as read. */
  readonly body: string;
  /** The numbers the reading becomes when one of its digits is a look-alike. */
  readonly far: ReadonlySet<number>;
}

/** A text with every look-alike of a digit turned into that digit. */
export function digits(text: string): string {
  return [...text].map((char) => DIGIT_FIX[char] ?? char).join('');
}

export function lookalikesOf(digit: string): readonly number[] {
  return LOOKALIKE[digit] ?? [];
}

function signOf(head: string): -1 | 0 | 1 {
  if (/\+/.test(head)) return 1;
  return MINUS.test(head) ? -1 : 0;
}

/** A modifier such as "+3" or "-2" out of one recognised word. */
export function signed(token: string): SignedNumber | null {
  const match = /^([^0-9A-Za-z]*)(.*)$/.exec(token.trim());
  if (!match) return null;
  const body = digits(match[2] ?? '').replace(/[^0-9]/g, '');
  if (!body) return null;
  return { sign: signOf(match[1] ?? ''), n: Number(body) };
}

/** The first whole number in a text, thousands separators left out. */
export function int(text: string): number | null {
  const match = /\d+/.exec(digits(text.replace(/[,.](?=\d{3})/g, '')));
  return match ? Number(match[0]) : null;
}

/** Whether dropping one character of the longer text gives the shorter. */
export function oneLess(long: string, short: string): boolean {
  return long.length === short.length + 1 && [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short);
}

/** One number of the ability table with what else it may have been. */
export function numberToken(raw: string): NumberToken | null {
  const match = /^([^0-9A-Za-z&\][!]*)(.*)$/.exec(raw.trim());
  if (!match) return null;
  const body = digits(match[2] ?? '').replace(/[^0-9]/g, '');
  if (!body) return null;
  const far = new Set<number>();
  [...body].forEach((char, i) => {
    for (const other of lookalikesOf(char)) far.add(Number(body.slice(0, i) + String(other) + body.slice(i + 1)));
  });
  return { sign: signOf(match[1] ?? ''), n: Number(body), body, far };
}
