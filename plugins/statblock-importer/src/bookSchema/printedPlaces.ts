import { unionAll, type Rect } from '../geometry/rect';
import type { Word } from './frameWords';
import type { PrintedPlace } from './schemaTypes';

/** Where words stand on the pages: neighbours of one printed line share a rectangle, so a marked value follows its lines. */

const boxOf = (word: Word): Rect => [word.x0, word.y0, word.x1, word.y1];

/** Runs of words that stand beside each other on one line. */
function runsOf(words: readonly Word[]): Word[][] {
  const runs: Word[][] = [];
  for (const word of words) {
    const last = runs.at(-1)?.at(-1);
    const beside = last !== undefined && last.page === word.page && word.x0 >= last.x0 && Math.min(last.y1, word.y1) - Math.max(last.y0, word.y0) > 0.4 * (word.y1 - word.y0) && word.x0 - last.x1 < 3 * word.size;
    if (beside) runs.at(-1)?.push(word);
    else runs.push([word]);
  }
  return runs;
}

export function placesOf(words: readonly Word[]): PrintedPlace[] {
  const byPage = new Map<number, Rect[]>();
  for (const run of runsOf(words)) {
    const [first] = run;
    const rect = unionAll(run.map(boxOf));
    if (first && rect) byPage.set(first.page, [...(byPage.get(first.page) ?? []), rect]);
  }
  return [...byPage].map(([page, rects]) => ({ page, rects }));
}
