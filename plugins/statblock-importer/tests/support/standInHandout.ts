/** The handout Atlas's stand-in tells its player view's listeners of (`atlasStandIn`). */
/** Whether players are shown a handout, and who hears it change. */
export function standInHandout(): { shown: () => boolean; set: (shown: boolean) => void; subscribe: (listener: () => void) => () => void } {
  let shown = false;
  const listeners = new Set<() => void>();
  return {
    shown: () => shown,
    set: (next) => {
      if (next === shown) return;
      shown = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
