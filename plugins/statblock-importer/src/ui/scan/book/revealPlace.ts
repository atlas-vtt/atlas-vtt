import { useLayoutEffect, type Dispatch, type RefObject } from 'react';
import type { ViewerAction } from './viewerState';

type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** The room, in screen pixels, a place keeps from the edges of the view the spread is seen through. */
const GAP = 4;

/** How far `start`-`end` moves to lie between `from` and `to`; its start where it is longer. */
function along(start: number, end: number, from: number, to: number): number {
  if (end - start > to - from || start < from) return from - start;
  return end > to ? to - end : 0;
}

/** How far, in screen pixels, `place` moves to lie inside `view`, `GAP` from its edges; from its start where it is larger. */
export function shiftIntoView(place: Edges, view: Edges): { readonly x: number; readonly y: number } {
  return { x: along(place.left, place.right, view.left + GAP, view.right - GAP), y: along(place.top, place.bottom, view.top + GAP, view.bottom - GAP) };
}

/** Scrolls the spread the least that shows `place`, a place on the page the view was `turned` to; the view stays where it is otherwise. */
export function useRevealed(place: RefObject<HTMLElement | null>, turned: boolean): void {
  useLayoutEffect(() => {
    const element = place.current;
    const view = element?.closest<HTMLElement>('.asi-book-spread');
    if (!turned || !element || !view) return;
    const away = shiftIntoView(element.getBoundingClientRect(), view.getBoundingClientRect());
    view.scrollLeft -= away.x;
    view.scrollTop -= away.y;
  }, [place, turned]);
}

/** A turn of the view lasts while it is drawn: the parts drawn below have shown what it was made for by then (`useRevealed`). */
export function useTurnDrawn(turn: number | null, dispatch: Dispatch<ViewerAction>): void {
  useLayoutEffect(() => {
    if (turn !== null) dispatch({ type: 'turned' });
  }, [turn, dispatch]);
}
