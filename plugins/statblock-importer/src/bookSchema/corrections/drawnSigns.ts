import { unionAll, type Rect } from '../../geometry/rect';
import type { Row, Word } from '../frameWords';
import { ICON } from '../marks';

/**
 * Signs a page draws between its words that are letters of no font: the times and the plus of a sum drawn as shapes, a
 * small picture. Nothing tells which sign it is, so a mark stands where it does and says that something is missing. Pure.
 */

/** The small shapes a page draws, by zero-based page. */
export type DrawnOf = (page: number) => readonly Rect[];

/** Why a line with such a mark is doubted. */
export const DRAWN = 'a sign is drawn, not written';

/** A sign is about as high as the words beside it, at least this share of them and at most that. */
const LEAST = 0.25;
const MOST = 1.3;
/** Longer than this it is a rule. */
const LONG = 2.5;

const isSign = ([x0, y0, x1, y1]: Rect, size: number): boolean => {
  const [width, height] = [x1 - x0, y1 - y0];
  return Math.min(width, height) >= LEAST * size && Math.max(width, height) <= MOST * size && Math.max(width, height) <= LONG * Math.min(width, height);
};

/** The line with a mark in every space between two words the page draws signs in. */
function markedRow(row: Row, drawn: DrawnOf): Row {
  const words = row.words.flatMap((word, at): Word[] => {
    const before = row.words[at - 1];
    if (!before || before.symbol || word.symbol) return [word];
    const size = Math.max(before.size, word.size);
    const [top, foot] = [Math.min(before.y0, word.y0), Math.max(before.y1, word.y1)];
    const own = unionAll(drawn(word.page).filter((rect) => isSign(rect, size) && rect[0] >= before.x1 - 1 && rect[2] <= word.x0 + 1 && (rect[1] + rect[3]) / 2 > top + 0.2 * (foot - top) && (rect[1] + rect[3]) / 2 < foot - 0.2 * (foot - top)));
    return own ? [{ ...word, text: ICON, symbol: true, spaced: true, hyphen: null, x0: own[0], y0: own[1], x1: own[2], y1: own[3] }, word] : [word];
  });
  return words.length === row.words.length ? row : { ...row, words };
}

export const withDrawnSigns = (rows: readonly Row[], drawn: DrawnOf): Row[] => rows.map((row) => markedRow(row, drawn));

/** A sign of no font stands between the words, not only before them, where it is the list's. */
export const holdsSign = (words: readonly Word[]): boolean => words.some((word, at) => word.symbol && words.slice(0, at).some((each) => !each.symbol) && words.slice(at + 1).some((each) => !each.symbol));
