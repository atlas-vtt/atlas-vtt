import { keyOf, textOf } from '../printedLines';
import type { Word } from '../frameWords';
import { styleOf } from './markedWords';

/** What makes a value in another statblock the same thing as one the user marked: what it is made of, and what it ends at. */

export type Shape = 'number' | 'dice' | 'words' | 'text' | 'none';

export function shapeOfWords(words: readonly Word[]): Shape {
  const text = textOf(words);
  if (text === '') return 'none';
  if (/^[+\u2212\u2013-]?\d*d\d/i.test(text)) return 'dice';
  if (/^[+\u2212\u2013-]?\d/.test(text)) return 'number';
  return words.length > 12 ? 'text' : 'words';
}

/** What parts a value from what follows it: other print, a mark, a comma, the end of its line, or nothing before the draft ends. */
export type Ending = 'style' | 'mark' | 'comma' | 'line' | 'end';

const MARK = /^[*\u2020\u2021\u2022|\u25cf]/;

function endsAt(ending: Ending, words: readonly Word[], at: number): boolean {
  const [word, next] = [words[at], words[at + 1]];
  if (!word || !next) return true;
  switch (ending) {
    case 'style': return styleOf(word) !== styleOf(next);
    case 'mark': return MARK.test(next.text);
    case 'comma': return /[,;]$/.test(word.text);
    case 'line': return word.line !== next.line;
    case 'end': return false;
  }
}

/** Why the marked words end where they do, `words` being what they were cut from. */
export function endingOf(words: readonly Word[], last: Word): Ending {
  const at = words.indexOf(last);
  if (at < 0 || at === words.length - 1) return 'end';
  return (['mark', 'style', 'comma', 'line'] as const).find((each) => endsAt(each, words, at)) ?? 'end';
}

/** The words from the first on up to the same ending. */
export function upTo(ending: Ending, words: readonly Word[]): Word[] {
  const at = words.findIndex((_, index) => endsAt(ending, words, index));
  return words.slice(0, at < 0 ? words.length : at + 1);
}

/** Every place where words spell the key, in one style. */
export function spelledIn(words: readonly Word[], key: string, count: number, style: string): Word[][] {
  return words.flatMap((word, at) => {
    const own = words.slice(at, at + count);
    return own.length === count && styleOf(word) === style && keyOf(textOf(own)) === key ? [own] : [];
  });
}
