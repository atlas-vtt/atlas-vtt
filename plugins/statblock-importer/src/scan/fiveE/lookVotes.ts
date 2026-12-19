import { wordsOf } from './wordHunks';
import { plainToken } from './wordTokens';

/**
 * What the pictures of a second look at a stretch of text say about one spot in it. A look at text
 * holds one reading a picture (`ScanLook`); a picture is cut with room around the stretch, so its
 * reading may begin and end with specks of what stands beside: a picture speaks for some words only
 * where it reads them next to the word before or after them.
 */

/** A spot of a line, found by the words around it. */
export interface Spot {
  /** The word before the spot and the word after it, as first read; `''` at an end of the line. */
  readonly before: string;
  readonly after: string;
}

/** The readings of a look's pictures, each as its words. */
export function pictureWords(look: string | null): string[][] {
  return (look ?? '').split('\n').map((reading) => wordsOf(plainToken(reading))).filter((words) => words.length > 0);
}

function holdsRun(words: readonly string[], run: readonly string[]): boolean {
  if (!run.length) return false;
  for (let start = 0; start + run.length <= words.length; start++) {
    if (run.every((word, offset) => words[start + offset] === word)) return true;
  }
  return false;
}

/** Whether a picture reads these words at the spot: beside the word before it, or beside the word after it. */
function holds(words: readonly string[], spot: Spot, at: readonly string[]): boolean {
  if (!spot.before && !spot.after) return words.length === at.length && holdsRun(words, at);
  return (spot.before !== '' && holdsRun(words, [spot.before, ...at])) || (spot.after !== '' && holdsRun(words, [...at, spot.after]));
}

/** How many pictures read one wording at the spot and not the other, for each of the two. */
export function pictureVotes(look: string | null, spot: Spot, first: readonly string[], second: readonly string[]): { first: number; second: number } {
  let forFirst = 0;
  let forSecond = 0;
  for (const words of pictureWords(look)) {
    const hasFirst = holds(words, spot, first);
    const hasSecond = holds(words, spot, second);
    if (hasFirst && !hasSecond) forFirst++;
    if (hasSecond && !hasFirst) forSecond++;
  }
  return { first: forFirst, second: forSecond };
}

/**
 * The word each picture reads at the spot, found by the word before it and the word after it (by
 * the one of them there is, at a line's end); none for a picture that reads neither neighbour, and
 * none at all where the spot has no word beside it to be found by.
 */
export function wordsAt(look: string | null, spot: Spot): string[] {
  if (!spot.before && !spot.after) return [];
  return pictureWords(look).flatMap((words) => {
    const found = words.findIndex((_, index) => (!spot.before || words[index - 1] === spot.before) && (!spot.after || words[index + 1] === spot.after));
    const word = words[found];
    return word === undefined ? [] : [word];
  });
}

/** The one word that at least two pictures read at the spot, and more of them than read any other; null where fewer agree. */
export function agreedWord(look: string | null, spot: Spot): string | null {
  const counts = new Map<string, number>();
  for (const word of wordsAt(look, spot)) counts.set(word, (counts.get(word) ?? 0) + 1);
  const [best, second] = [...counts].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 2 && (!second || second[1] < best[1]) ? best[0] : null;
}
