import type React from 'react';

/** A result's own controls (close, Details): a click on one does what it says and nothing more. */
const CONTROLS = 'button, a, input, select, textarea';

/** A click handler that dismisses a roll's result wherever the click lands on it but on one of its controls. */
export function dismissOnSurfaceClick(dismiss: () => void): (event: React.MouseEvent<HTMLElement>) => void {
  return (event) => {
    // Asked of the result's own controls, not of the target's type: a target of another window (a
    // popped-out map) is no `Element` of this one, and the player page has no Obsidian helpers.
    const target = event.target as Node;
    if (Array.from(event.currentTarget.querySelectorAll(CONTROLS)).some((control) => control.contains(target))) return;
    dismiss();
  };
}
