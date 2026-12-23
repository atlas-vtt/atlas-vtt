import { wheelPixels } from './spreadZoom';

/**
 * The wheel over a spread with a highlight's note open on it. The note has the wheel while the pointer is over its
 * popover, and also while it is written in, wherever over the pages the pointer rests: who types a note and turns the
 * wheel means the note.
 */

const NOTE = '.asi-reader-note';

/** The note in `spread` that has the wheel turned over `target`, if one does. */
function noteWithWheel(spread: HTMLElement, target: EventTarget | null): HTMLElement | null {
  const under = (target as Partial<Element> | null)?.closest?.('.asi-reader-popover')?.querySelector<HTMLElement>(NOTE);
  if (under) return under;
  const written = spread.ownerDocument.activeElement?.closest<HTMLElement>(NOTE);
  return written && spread.contains(written) ? written : null;
}

/**
 * Gives `event` to the open note where the note has the wheel; whether it did, so that no page turns. A note shown
 * whole has nothing to scroll and leaves the event to the spread's pan.
 */
export function noteTakesWheel(spread: HTMLElement, event: WheelEvent): boolean {
  const note = noteWithWheel(spread, event.target);
  if (!note) return false;
  if (note.scrollHeight - note.clientHeight <= 1) {
    event.preventDefault();
    return true;
  }
  event.stopPropagation();
  // Over the note itself the browser scrolls it, as smoothly as any other text.
  if (note.contains(event.target as Node | null)) return true;
  event.preventDefault();
  note.scrollTop += wheelPixels(event.deltaY, event.deltaMode, note.clientHeight);
  return true;
}
