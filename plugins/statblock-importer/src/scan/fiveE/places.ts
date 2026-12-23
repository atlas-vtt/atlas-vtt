import type { OcrWord, Rect } from '../scanTypes';
import { spanOf } from './looks';

/** Where the numbers of a statblock's lines stand on the page: the places a second look is taken at. */

/** A word from its `from`th character on, by that share of its width. */
function restOf(word: OcrWord, from: number): Rect {
  return { x0: word.x0 + (word.x1 - word.x0) * from / word.text.length, y0: word.y0, x1: word.x1, y1: word.y1 };
}

/**
 * The words after the label a line begins with, the label cut off a word it runs into; a word that
 * reads as `stop` ends them. None where the line does not begin with the label.
 */
export function wordsAfter(words: readonly OcrWord[], label: RegExp, stop?: RegExp): Rect[] {
  const lead = label.exec(words.map((word) => word.text).join(' '))?.[0].length;
  if (lead === undefined) return [];
  const out: Rect[] = [];
  let offset = 0;
  for (const word of words) {
    const end = offset + word.text.length;
    if (stop && offset >= lead && stop.test(word.text)) break;
    if (offset >= lead) out.push(word);
    else if (end > lead) out.push(restOf(word, lead - offset));
    offset = end + 1;
  }
  return out;
}

/** The number that follows a label inside a line ("XP 8,400"): the rest of the label's word where digits stand there, else the next word. */
export function numberAfter(words: readonly OcrWord[], label: RegExp): Rect | null {
  const at = words.findIndex((word) => label.test(word.text));
  const word = words[at];
  const found = word ? label.exec(word.text) : null;
  if (!word || !found) return null;
  const end = found.index + found[0].length;
  return /\d/.test(word.text.slice(end)) ? spanOf([restOf(word, end)]) : spanOf(words.slice(at + 1, at + 2));
}
