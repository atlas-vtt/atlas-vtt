import { useRef, type MouseEvent } from 'react';

interface BarPointerHandlers {
  onMouseEnter: (event: MouseEvent<HTMLElement>) => void;
  onMouseMove: (event: MouseEvent<HTMLElement>) => void;
  onMouseLeave: (event: MouseEvent<HTMLElement>) => void;
}

/**
 * The mouse handlers of a bar that wakes when used and falls asleep when not. `onUse` runs for each use, with
 * `waking` true when it wakes the bar. Only a pointer that moved has used the bar: the bar's own collapse slides
 * a card out from under a resting pointer, and the browser answers with events where the pointer already was.
 * Leaving a sleeping bar is no use of it either.
 */
export function useBarPointer(awake: boolean, onUse: (bar: HTMLElement, waking: boolean) => void): BarPointerHandlers {
  const pointerAt = useRef<{ x: number; y: number } | null>(null);
  const moved = (event: MouseEvent): boolean => {
    const last = pointerAt.current;
    pointerAt.current = { x: event.clientX, y: event.clientY };
    return last?.x !== event.clientX || last.y !== event.clientY;
  };
  return {
    onMouseEnter: (event) => { if (moved(event)) onUse(event.currentTarget, true); },
    onMouseMove: (event) => { if (moved(event)) onUse(event.currentTarget, !awake); },
    onMouseLeave: (event) => { if (moved(event) && awake) onUse(event.currentTarget, false); },
  };
}
