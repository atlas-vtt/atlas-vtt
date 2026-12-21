import { useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type RefObject } from 'react';
import type { Rect } from '../../../geometry/rect';
import type { PageSize } from '../../read/placed';
import type { ViewerAction } from './viewerState';

type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

interface Shift {
  readonly x: number;
  readonly y: number;
}

/** The room, in screen pixels, a card keeps from the edges of the view the spread is seen through. */
const GAP = 4;
const STILL: Shift = { x: 0, y: 0 };

/** How far `start`-`end` moves to lie between `from` and `to`; its start where it is longer. */
function along(start: number, end: number, from: number, to: number): number {
  if (end - start > to - from || start < from) return from - start;
  return end > to ? to - end : 0;
}

/** How far, in screen pixels, a card at `card` moves to lie whole inside `view`, `GAP` from its edges. */
export function shiftIntoView(card: Edges, view: Edges): Shift {
  return { x: along(card.left, card.right, view.left + GAP, view.right - GAP), y: along(card.top, card.bottom, view.top + GAP, view.bottom - GAP) };
}

/**
 * How far, in screen pixels, `card` and the place it asks about, `asked`, move to lie together inside `view`: along a
 * side the view is too short for both, the place alone, from its start where it is longer than the view.
 */
export function shiftBothIntoView(card: Edges, asked: Edges, view: Edges): Shift {
  const both = { left: Math.min(card.left, asked.left), right: Math.max(card.right, asked.right), top: Math.min(card.top, asked.top), bottom: Math.max(card.bottom, asked.bottom) };
  const [together, alone] = [shiftIntoView(both, view), shiftIntoView(asked, view)];
  const fits = (from: number, to: number, start: number, end: number): boolean => to - from <= end - start - 2 * GAP;
  return { x: fits(both.left, both.right, view.left, view.right) ? together.x : alone.x, y: fits(both.top, both.bottom, view.top, view.bottom) ? together.y : alone.y };
}

/** Where `asked`, in points of the page `size` the card stands on, is on screen. */
function askedEdges(card: HTMLElement, asked: Rect, size: PageSize): Edges | null {
  const page = card.closest<HTMLElement>('.asi-book-page')?.getBoundingClientRect();
  if (!page) return null;
  const [x, y] = [page.width / Math.max(1, size.width), page.height / Math.max(1, size.height)];
  return { left: page.left + asked[0] * x, right: page.left + asked[2] * x, top: page.top + asked[1] * y, bottom: page.top + asked[3] * y };
}

/** What a question's card asks about: a place on the page it stands on. */
export interface Asked {
  readonly rect: Rect;
  readonly page: PageSize;
}

/**
 * How far, in the card's own pixels, a question's card over a page moves to lie whole inside the view the spread is
 * seen through: the view cuts what stands past its edge, where the strip, the bar or the window's edge begins, and a
 * press there lands on them. `applied`: the move the card shows now. `reveal`: the view first scrolls the least that
 * shows the card where it stands and what it asks about, `asked` (`shiftBothIntoView`).
 */
export function placeInView(card: HTMLElement, applied: Shift, reveal: Asked | null): Shift {
  const view = card.closest<HTMLElement>('.asi-book-spread');
  if (!view) return STILL;
  // The pages' layer is scaled while a zoom glides: the move is in the card's pixels, not the screen's.
  const scale = (): number => {
    const height = card.getBoundingClientRect().height;
    return card.offsetHeight > 0 && height > 0 ? height / card.offsetHeight : 1;
  };
  const standing = (): Edges => {
    const rect = card.getBoundingClientRect();
    const [x, y] = [applied.x * scale(), applied.y * scale()];
    return { left: rect.left - x, right: rect.right - x, top: rect.top - y, bottom: rect.bottom - y };
  };
  if (reveal) {
    const stands = standing();
    const away = shiftBothIntoView(stands, askedEdges(card, reveal.rect, reveal.page) ?? stands, view.getBoundingClientRect());
    view.scrollLeft -= away.x;
    view.scrollTop -= away.y;
  }
  const shift = shiftIntoView(standing(), view.getBoundingClientRect());
  return { x: shift.x / scale(), y: shift.y / scale() };
}

/** The card's move as its style. */
export function cardShift(shift: Shift): CSSProperties {
  return { '--asi-card-x': `${shift.x}px`, '--asi-card-y': `${shift.y}px` } as CSSProperties;
}

/**
 * A card kept in the view as its style: looked at again as the view pans or changes size, or the card does, or the page
 * it stands on (a zoom moves the card without a scroll). Only a card on the page the view was `turned` to is revealed
 * first, with the place `rect` of its page `page` it asks about: a card that comes because teaching asked again or the
 * next question came keeps the view where the user is.
 */
export function useInView(card: RefObject<HTMLElement | null>, question: string, turned: boolean, rect: Rect, page: PageSize): CSSProperties {
  const [shift, setShift] = useState(STILL);
  // The move the card shows: a look before React has drawn the last one measures the card where it still stands.
  const shown = useRef(STILL);
  const asked = useRef<Asked>({ rect, page });
  useLayoutEffect(() => {
    shown.current = shift;
    asked.current = { rect, page };
  }, [shift, rect, page]);
  useLayoutEffect(() => {
    const element = card.current;
    const view = element?.closest<HTMLElement>('.asi-book-spread');
    if (!element || !view) return undefined;
    let reveal = turned;
    const look = (): void => {
      const next = placeInView(element, shown.current, reveal ? asked.current : null);
      reveal = false;
      setShift((now) => (Math.abs(next.x - now.x) < 0.5 && Math.abs(next.y - now.y) < 0.5 ? now : next));
    };
    look();
    view.addEventListener('scroll', look, { passive: true });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look);
    for (const watched of [view, element, element.closest<HTMLElement>('.asi-book-page')]) if (watched) sizes?.observe(watched);
    return () => {
      view.removeEventListener('scroll', look);
      sizes?.disconnect();
    };
  }, [card, question, turned]);
  return cardShift(shift);
}

/** A turn of the view lasts while it is drawn: the parts drawn below have revealed its card by then (`useInView`). */
export function useTurnDrawn(turn: number | null, dispatch: Dispatch<ViewerAction>): void {
  useLayoutEffect(() => {
    if (turn !== null) dispatch({ type: 'turned' });
  }, [turn, dispatch]);
}
