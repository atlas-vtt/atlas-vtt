import { useCallback, useEffect, useState, type RefObject } from 'react';
import { highlightAt } from '../../read/pageHighlightShapes';
import type { Highlight } from '../../read/readerTypes';
import { pointIn } from '../../read/spreads';
import type { PageSize } from './placed';

/** The highlight the pointer is over and the one pressed, by id, with what the page hears of the pointer. */
export interface HighlightPointer {
  readonly over: string | null;
  readonly pressed: string | null;
  readonly move: (event: React.PointerEvent) => void;
  readonly down: (event: React.PointerEvent) => void;
  readonly up: () => void;
  readonly leave: () => void;
}

/**
 * Which of a page's highlights the pointer is over and which is pressed, so each shows it can be pressed. A drag that
 * selects text across a highlight shows neither. A tool on the pages shows none either: its layer takes the pointer, so
 * the page hears none of it.
 */
export function useHighlightPointer(
  highlights: readonly Highlight[],
  size: PageSize,
  page: RefObject<HTMLElement | null>,
  pageIndex?: number,
): HighlightPointer {
  const [over, setOver] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const leave = useCallback(() => {
    setOver(null);
    setPressed(null);
  }, []);
  useEffect(() => {
    setOver(null);
    setPressed(null);
  }, [pageIndex]);
  const at = (event: React.PointerEvent): string | null => {
    const bounds = page.current?.getBoundingClientRect();
    return bounds && highlights.length > 0 ? highlightAt(highlights, pointIn({ x: event.clientX, y: event.clientY }, bounds, size))?.id ?? null : null;
  };
  const selecting = (event: React.PointerEvent): boolean => (event.buttons & 1) !== 0 && !(page.current?.ownerDocument.getSelection()?.isCollapsed ?? true);
  return {
    over,
    pressed,
    move: (event) => {
      const now = selecting(event) ? null : at(event);
      if (now !== over) setOver(now);
      if (pressed !== null && now !== pressed) setPressed(null);
    },
    down: (event) => {
      if (event.button === 0) setPressed(at(event));
    },
    up: () => setPressed(null),
    leave,
  };
}
