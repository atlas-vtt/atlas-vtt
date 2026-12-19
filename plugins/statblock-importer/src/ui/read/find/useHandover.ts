import { useEffect, useRef } from 'react';
import type { Shelf } from '../../../shelf/Shelf';
import type { Handover } from '../../../shelf/shelfTypes';

/**
 * Takes what a search of all books hands to this book's search as it opens the book: now, where it waits already,
 * and whenever it comes while the search is mounted. Whichever of the book's views is mounted first takes it.
 */
export function useHandover(shelf: Shelf | null, sha256: string, onHandover: (handover: Handover) => void): void {
  const latest = useRef(onHandover);
  useEffect(() => {
    latest.current = onHandover;
  });
  useEffect(() => {
    if (!shelf) return undefined;
    const take = (): void => {
      const handover = shelf.take(sha256);
      if (handover) latest.current(handover);
    };
    take();
    return shelf.onHandover(sha256, take);
  }, [shelf, sha256]);
}
