/**
 * The page references in a page's text, in English: a page word ("page", "pages", "p.", "pp.", "pg.", "pgs.") right
 * before a number, or a list or range of them ("pp. 12–14", "pages 88 and 91", "p. 43, 47"). A number without such a
 * word before it is never one: feet, gold, dice and years stay text; nor is a page of another book named just before
 * ("the Wanderer's Guide (pg. 74)"). Pure.
 */

export interface PageReference {
  /** The printed number referred to. */
  readonly number: number;
  /** The characters to press, as the page counts them (from, to exclusive): the page word with the first number. */
  readonly from: number;
  readonly to: number;
}

/** A line of the page: its text and the index of its first character among the page's characters. */
export interface TextLine {
  readonly text: string;
  readonly first: number;
}

/** A page word, not the end of a longer word, before a number. */
const WORD = /(?<![\p{L}\d])(?:pages?|pgs?\.|pp?\.)\s*(?=\d)/giu;
/** A number of up to four digits that is not part of a longer number, a decimal or a word ("12th", "3d6"). */
const NUMBER = /\d{1,4}(?![\d\p{L}]|[.,]\d)/uy;
/** What joins the numbers of one reference: a range's dash or "to", a list's comma, "and", "&" or "or". */
const JOIN = /\s*(?:[-–—]|to\b|,|and\b|&|or\b)\s*/uy;
/**
 * A page of another book: a title word ("Guide", "Handbook", "Manual", "Book", "Rules", "Rulebook", "Bestiary",
 * "Compendium", "Companion", "Supplement", "Edition", "Volume") in the words just before the page word.
 */
const OTHER_BOOK = /\b(?:guide|handbook|manual|book|rules|rulebook|bestiary|compendium|companion|supplement|edition|vol\.|volume)\W{0,3}(?:\(|,)?\s*$/iu;
/**
 * A page word at a line's end before a number at the next one's start is a reference only after a word that leads to
 * one ("see page / 62", "on page / 62"): a table's numbers start lines ("seven missing pages / 86 A rusty key").
 */
const LEADS_ACROSS = /(?:^|[\s([])(?:see|on|at|to|from|in|also|cf\.)\s*$/iu;
/** How far back the words before a page word are read for another book's title. */
const TITLE_REACH = 24;
/** Numbers of one reference at most. */
const MOST = 6;

/** The page's text, its lines joined by a space, and the page's character index of each of its characters (`-1` for a joining space). */
function joined(lines: readonly TextLine[]): { readonly text: string; readonly origin: readonly number[] } {
  let text = '';
  const origin: number[] = [];
  for (const line of lines) {
    if (text) {
      text += ' ';
      origin.push(-1);
    }
    text += line.text;
    for (let at = 0; at < line.text.length; at++) origin.push(line.first + at);
  }
  return { text, origin };
}

export function pageReferences(lines: readonly TextLine[]): PageReference[] {
  const { text, origin } = joined(lines);
  const found: PageReference[] = [];
  const char = (at: number): number => origin[at] ?? -1;
  for (const word of text.matchAll(WORD)) {
    const before = text.slice(Math.max(0, word.index - TITLE_REACH), word.index);
    if (OTHER_BOOK.test(before)) continue;
    let at = word.index + word[0].length;
    const across = origin.slice(word.index, at).includes(-1);
    if (across && !LEADS_ACROSS.test(before)) continue;
    let start = word.index;
    for (let count = 0; count < MOST; count++) {
      NUMBER.lastIndex = at;
      const number = NUMBER.exec(text);
      if (!number) break;
      const end = at + number[0].length;
      const from = char(start);
      const to = char(end - 1);
      if (from >= 0 && to >= from) found.push({ number: Number(number[0]), from, to: to + 1 });
      JOIN.lastIndex = end;
      const join = JOIN.exec(text);
      if (!join) break;
      at = end + join[0].length;
      start = at;
    }
  }
  return found;
}
