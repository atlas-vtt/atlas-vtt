import { useEffect, useRef, type RefObject } from 'react';
import { handledByAnotherControl } from '../../keyboard/tooltipEscape';

/**
 * Enter on a button presses it and on a colour cell opens the picker; anywhere else in the modal
 * it saves. A popout's elements are not `instanceof` this window's classes.
 */
function takesEnter(target: EventTarget | null): boolean {
  return (target as Element | null)?.closest?.('button, input[type="color"]') != null;
}

/**
 * Whether a key was pressed in the dialog, or with nothing focused. Layers opened from it (the ring panel, a ring's
 * menu, a confirmation) stand beside it in the window and take their own keys. By the event's path: a popout's nodes
 * are not this window's `Node`s.
 */
function pressedIn(overlay: HTMLElement | null, event: KeyboardEvent): boolean {
  const target = event.target as { nodeType?: number } | null;
  const focused = target?.nodeType === Node.ELEMENT_NODE && target !== overlay?.ownerDocument.body;
  return !overlay || !focused || event.composedPath().includes(overlay);
}

/** Escape closes the Edit Token dialog and Enter saves it, for keys pressed in it that no control of it took. */
export function useEditTokenKeys(overlay: RefObject<HTMLElement | null>, onClose: () => void, onSave: () => void): void {
  const latest = useRef({ onClose, onSave });
  latest.current = { onClose, onSave };
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      // A control that took the key itself (a switch, an open list) has prevented the default.
      if (handledByAnotherControl(e) || !pressedIn(overlay.current, e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        latest.current.onClose();
      } else if (e.key === 'Enter' && !takesEnter(e.target)) {
        e.preventDefault();
        latest.current.onSave();
      }
    };
    // The window the dialog is in
    const win = overlay.current?.ownerDocument.defaultView ?? window;
    win.addEventListener('keydown', handleKeyDown);
    return () => win.removeEventListener('keydown', handleKeyDown);
  }, [overlay]);
}
