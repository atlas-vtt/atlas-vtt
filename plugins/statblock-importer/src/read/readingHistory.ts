/**
 * The way back through a book's jumps, as a browser keeps it: each jump keeps where the reader was, Back returns there
 * and Forward goes on again, and a jump after going back drops the way forward. Page turns are no jumps. Pure.
 */

/** Where the reader was: the page in view and, zoomed in, the middle of what was in view as a share of the pages' size. */
export interface ReadingPlace {
  readonly page: number;
  readonly middle: { readonly x: number; readonly y: number } | null;
}

export interface ReadingHistory {
  /** The places jumped from, the last one last. */
  readonly back: readonly ReadingPlace[];
  /** The places gone back from, the nearest one last. */
  readonly forward: readonly ReadingPlace[];
}

/** Places kept either way at most; the oldest go first. */
export const HISTORY_LIMIT = 50;

export const NO_HISTORY: ReadingHistory = { back: [], forward: [] };

const kept = (places: readonly ReadingPlace[]): readonly ReadingPlace[] => (places.length > HISTORY_LIMIT ? places.slice(places.length - HISTORY_LIMIT) : places);

/** The history after a jump from `from` to the page `to`; a jump to the page in view keeps no place. */
export function jumped(history: ReadingHistory, from: ReadingPlace, to: number): ReadingHistory {
  if (to === from.page) return history;
  const last = history.back.at(-1);
  // A jump from the very place the last one led back to keeps it once.
  const same = last !== undefined && last.page === from.page && last.middle?.x === from.middle?.x && last.middle?.y === from.middle?.y;
  const back = same ? history.back : kept([...history.back, from]);
  return { back, forward: [] };
}

/** Where Back leads from `here`, and the history after it; `null` where there is nowhere to go back to. */
export function goneBack(history: ReadingHistory, here: ReadingPlace): { readonly place: ReadingPlace; readonly history: ReadingHistory } | null {
  const place = history.back.at(-1);
  if (!place) return null;
  return { place, history: { back: history.back.slice(0, -1), forward: kept([...history.forward, here]) } };
}

/** Where Forward leads from `here`, and the history after it; `null` where there is nowhere to go on to. */
export function goneForward(history: ReadingHistory, here: ReadingPlace): { readonly place: ReadingPlace; readonly history: ReadingHistory } | null {
  const place = history.forward.at(-1);
  if (!place) return null;
  return { place, history: { back: kept([...history.back, here]), forward: history.forward.slice(0, -1) } };
}
