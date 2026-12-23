import { getHistoryStore, type HistoryHost } from '../stores/history';
import type { Point } from '../online/movement/index';

/** The drags fingers and the mouse make on the player window now. */
export interface WindowDrags {
  draggerOf(tokenId: string): string | undefined;
  ways(): ReadonlyMap<string, readonly Point[]>;
}

/** The drags of the player window, by the history of the store whose scene it shows: every reading of that store carries it (`FloorStore`). */
const windowDrags = new WeakMap<object, WindowDrags>();
const NO_WAYS: ReadonlyMap<string, readonly Point[]> = new Map();

const keyOf = (store: HistoryHost): object => getHistoryStore(store) ?? store;

/** The player window moves tokens of the scene in `store` through `drags` from now on; null, it no longer does. */
export function setWindowDrags(store: HistoryHost, drags: WindowDrags | null): void {
  if (drags) windowDrags.set(keyOf(store), drags);
  else windowDrags.delete(keyOf(store));
}

/**
 * Whether a token is dragged on the player window: it is then drawn right under the finger. A drag
 * followed over the network is played out a little behind instead (`TokenPlaces`). Asked of the drags
 * themselves, so it ends with the drag however that ends: the finger's release, the GM's hand, a pause.
 */
export function heldOnWindow(store: HistoryHost, tokenId: string): boolean {
  return windowDrags.get(keyOf(store))?.draggerOf(tokenId) !== undefined;
}

/** The way of each token dragged on the player window now, by token id: from where it was taken to where it would land. */
export function windowDragWays(store: HistoryHost): ReadonlyMap<string, readonly Point[]> {
  return windowDrags.get(keyOf(store))?.ways() ?? NO_WAYS;
}
