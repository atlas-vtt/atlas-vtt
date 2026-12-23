import { useEffect, useState, type RefObject } from 'react';

/**
 * Whether a part of a panel opened under a book's flight may show: not in the frame the flight sets out in, whose
 * press must be answered by the flying cover at once, but from the frame after it; at once where no flight carries
 * the panel in.
 */
export function useAfterFirstFrame(flown: boolean, element: RefObject<HTMLElement | null>): boolean {
  const [ready, setReady] = useState(!flown);
  useEffect(() => {
    const win = element.current?.win;
    if (ready || !win) return undefined;
    let later = 0;
    const frame = win.requestAnimationFrame(() => {
      later = win.setTimeout(() => setReady(true), 0);
    });
    return () => {
      win.cancelAnimationFrame(frame);
      win.clearTimeout(later);
    };
  }, [ready, element]);
  return ready;
}
