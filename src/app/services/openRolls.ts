let open = false;

/** Runs a roll every player is told of, whatever the GM's own rolls do: a player's, or one the GM chose to show. */
export function rollInTheOpen(run: () => void): void {
  const before = open;
  open = true;
  try {
    run();
  } finally {
    open = before;
  }
}

/** Whether the roll being announced now is such a one: asked by who hears of it, in the same task (`dice-rolled`). */
export const isOpenRoll = (): boolean => open;
