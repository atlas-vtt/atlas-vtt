/** The tokens fingers and the mouse drag on the player window now, by the store of the scene it shows. */
const held = new WeakMap<object, Set<string>>();

/**
 * Whether a token is dragged on the player window: it is then drawn right under the finger. A drag
 * followed over the network is played out a little behind instead (`TokenPlaces`).
 */
export function heldOnWindow(store: object, tokenId: string): boolean {
  return held.get(store)?.has(tokenId) === true;
}

export function setHeldOnWindow(store: object, tokenId: string, holds: boolean): void {
  const tokens = held.get(store) ?? new Set<string>();
  if (holds) tokens.add(tokenId);
  else tokens.delete(tokenId);
  held.set(store, tokens);
}
