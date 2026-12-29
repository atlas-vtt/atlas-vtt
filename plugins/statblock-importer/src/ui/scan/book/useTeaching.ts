import { useEffect } from 'react';
import { useExtraction, useTeaches } from '../useExtraction';

/**
 * Teaching goes on where it was left once the book view shows a book that is taught. What it asks waits in the count of
 * what is left to check: the view stays where the user is until they go to it.
 */
export function useTeaching(): void {
  const { teacher } = useExtraction();
  const teaches = useTeaches();
  useEffect(() => {
    if (teaches) void teacher?.resume();
  }, [teacher, teaches]);
}
