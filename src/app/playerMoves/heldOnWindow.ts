/** The drags fingers and the mouse make on the player window now. */
interface WindowDrags {
  draggerOf(tokenId: string): string | undefined;
}

/** The drags of the player window, by the store of the scene it shows. */
const windowDrags = new WeakMap<object, WindowDrags>();

/** The player window moves tokens of the scene in `store` through `drags` from now on; null, it no longer does. */
export function setWindowDrags(store: object, drags: WindowDrags | null): void {
  if (drags) windowDrags.set(store, drags);
  else windowDrags.delete(store);
}

/**
 * Whether a token is dragged on the player window: it is then drawn right under the finger. A drag
 * followed over the network is played out a little behind instead (`TokenPlaces`). Asked of the drags
 * themselves, so it ends with the drag however that ends: the finger's release, the GM's hand, a pause.
 */
export function heldOnWindow(store: object, tokenId: string): boolean {
  return windowDrags.get(store)?.draggerOf(tokenId) !== undefined;
}
