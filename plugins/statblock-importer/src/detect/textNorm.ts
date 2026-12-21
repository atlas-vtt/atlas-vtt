/** Text forms the reading compares by: printed text tidied, and keys of plain lower-case words. */

const SPACES = /[\s\u00a0]+/g;
const QUOTES_SINGLE = /[\u2018\u2019\u2032]/g;
const QUOTES_DOUBLE = /[\u201c\u201d]/g;
const DASHES = /[\u2010\u2011\u2012\u2013\u2014\u2212]/g;
const SOFT_HYPHENS = /\u00ad/g;

/** Control codes are layout or leaders (U+0007, U+0008 in a table of contents), never text; tab and newline read as spaces. */
export function dropControls(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code === 0x09 || code === 0x0a || code === 0x0d) out += ' ';
    else if (code >= 0x20 && code !== 0x7f) out += char;
  }
  return out;
}

/** Printed text, tidied: NFKC, straight quotes, ASCII dashes and minus, no soft hyphens, one space. */
export function norm(text: string): string {
  return dropControls(text)
    .normalize('NFKC')
    .replace(QUOTES_SINGLE, "'")
    .replace(QUOTES_DOUBLE, '"')
    .replace(DASHES, '-')
    .replace(SOFT_HYPHENS, '')
    .replace(SPACES, ' ')
    .trim();
}

/** Lower-case words and digits joined by single spaces: "Motives & Tactics:" → "motives tactics". */
export function normKey(text: string): string {
  return norm(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Text as printed, with controls and soft hyphens gone and one space between words (values). */
export function printed(text: string): string {
  return spanText(text).trim();
}

/** A span's text with controls and soft hyphens gone and spaces collapsed, its edge spaces kept. */
export function spanText(text: string): string {
  return dropControls(text).replace(SOFT_HYPHENS, '').replace(SPACES, ' ');
}

/** Words of three or more letters: how names and headings are told from numbers. */
export const HAS_WORD = /[A-Za-z\u00c0-\u024f]{3}/;

/** A whole number with an optional sign, a fraction or decimals: "12", "+3", "1/4", "2.5". */
export const NUMBER = /^[+\-\u2212\u2013]?\d+(?:[/.,]\d+)?$/;

/** A dice term: "d6", "2d8", "1d12+2". */
export const DICE = /\b\d*d(?:4|6|8|10|12|20|100)\b/i;

/** "Goblin Boss" from "GOBLIN BOSS"; text with lower-case letters stays as it is. */
export function titleCase(text: string): string {
  if (/\p{Ll}/u.test(text)) return text;
  return text.toLowerCase().replace(/(^|[\s(\-/])(\p{Ll})/gu, (_match, before: string, letter: string) => `${before}${letter.toUpperCase()}`);
}

/** Ends a sentence: `.`, `!`, `?` or `:` before closing quotes or brackets. */
export function endsSentence(text: string): boolean {
  return /[.!?:]["')\]\u201d\u2019]*$/.test(text.trim());
}

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed === '' ? 0 : trimmed.split(/\s+/).length;
}

/** Words a lead-in may have before it may read as a sentence rather than a name. */
const NAME_LEAD_WORDS = 4;

/**
 * A "Lead: text" or "Lead. text" opens with a name, not a sentence: at most four words outside
 * brackets ("Commanding bleat (thrice a day)"), a list of keywords ("Undead, incorporeal, dark
 * sight"), or at least half its words capitalised ("Scream into the Void - Action"). "Can cast
 * the following spells at will:" is a sentence.
 */
export function nameLike(lead: string): boolean {
  const bare = lead.replace(/\([^)]*\)/g, ' ');
  const words = bare.trim().split(/\s+/).filter((word) => /\p{L}/u.test(word));
  if (words.length <= NAME_LEAD_WORDS || bare.includes(',')) return true;
  return words.filter((word) => /^\P{Ll}/u.test(word)).length * 2 >= words.length;
}
