import type { Word } from '../frameWords';
import type { Draft } from '../drafts';
import type { PrintedPlace } from '../schemaTypes';

/** The words of a statblock's drafts, and those a place on the page marks. */

/** A draft's words as they are printed: a label may stand behind its value ("6 HP"). */
export function wordsOf(draft: Draft): Word[] {
  return [...draft.label, ...draft.value].sort((a, b) => a.page - b.page || a.line - b.line || a.x0 - b.x0);
}

export function insidePlace(word: Word, place: PrintedPlace): boolean {
  const [x, y] = [(word.x0 + word.x1) / 2, (word.y0 + word.y1) / 2];
  return word.page === place.page && place.rects.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
}

export function markedBy(drafts: readonly Draft[], place: PrintedPlace): Word[] {
  return drafts.flatMap((draft) => wordsOf(draft).filter((word) => insidePlace(word, place)));
}

/** How a word is set, its size included. */
export const styleOf = (word: Word | undefined): string => (word ? `${word.face}|${word.bold}|${word.italic}|${word.color}|${Math.round(word.size)}` : '');

/** The style of the first word that has letters. */
export const styleOfAll = (words: readonly Word[]): string => styleOf(words.find((word) => /\p{L}/u.test(word.text)) ?? words[0]);
