let open = false;

/**
 * Runs a roll that every player is told of whatever the GM's own rolls do (`isOpen`: a player's, or one the GM chose to
 * show), or one that is the GM's to keep, also within the other kind.
 */
export function withOpenRoll(isOpen: boolean, run: () => void): void {
  const before = open;
  open = isOpen;
  try {
    run();
  } finally {
    open = before;
  }
}

/** Whether the roll being announced now is told to every player: asked by who hears of it, in the same task (`dice-rolled`). */
export const isOpenRoll = (): boolean => open;
