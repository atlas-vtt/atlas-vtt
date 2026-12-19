import { useEffect, useState, type RefObject } from 'react';
import { wheelPixels } from './spreadZoom';
import { WheelTurns } from './wheelTurns';

/** Whether `element` could not scroll further `down` (or up): its content fits, or its scroll stands at that end. */
function atEnd(element: HTMLElement, down: boolean): boolean {
  const room = element.scrollHeight - element.clientHeight;
  return room <= 1 || (down ? element.scrollTop >= room - 1 : element.scrollTop <= 1);
}

/**
 * The wheel turns the pages of the spread in `view` (`WheelTurns`), as a key turns them (`turn`); Ctrl or Cmd with the
 * wheel stays the zoom's. Heard before the spread's own wheel, which pans it when zoomed, so where a gesture begins is
 * read before that gesture's first pan.
 */
export function useWheelTurns(view: RefObject<HTMLElement | null>, turn: (step: number) => void): void {
  const [turns] = useState(() => new WheelTurns());
  useEffect(() => {
    const element = view.current;
    if (!element) return undefined;
    const wheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey) return;
      const pixels = wheelPixels(event.deltaY, event.deltaMode, element.clientHeight);
      if (pixels === 0) return;
      const step = turns.take(pixels, event.timeStamp, (down) => atEnd(element, down));
      if (atEnd(element, pixels > 0)) event.preventDefault();
      if (step !== 0) turn(step);
    };
    element.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => element.removeEventListener('wheel', wheel, { capture: true });
  }, [view, turns, turn]);
}
