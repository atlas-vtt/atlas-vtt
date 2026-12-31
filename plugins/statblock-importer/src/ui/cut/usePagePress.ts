import { useEffect, useMemo, useRef } from 'react';
import type React from 'react';
import type { PagePoint } from '../../read/spreads';

/** A press that moves this many CSS pixels is a drag; a finger is less steady. */
const DRAG_PX = 5;
const DRAG_TOUCH_PX = 12;

/** Whether the pointer of a press that began at `from` has moved so far that it is a drag. */
export const isDrag = (event: React.PointerEvent, from: { readonly x: number; readonly y: number }): boolean => Math.hypot(event.clientX - from.x, event.clientY - from.y) >= (event.pointerType === 'touch' ? DRAG_TOUCH_PX : DRAG_PX);
/** A finger that rests this long means no click. */
const LONG_PRESS_MS = 500;

/** A press on a page where a drag draws a square and a click takes what is there. */
export interface PagePress {
  readonly down: (event: React.PointerEvent, at: PagePoint) => void;
  /** Whether the press is still one that may become a click; once it is a drag, `onDrag` was told where it began. */
  readonly move: (event: React.PointerEvent) => boolean;
  /** Where the drag it became began; `null` before it is one. Known at once, though the view is drawn with it a moment later. */
  readonly dragged: () => PagePoint | null;
  /** Whether the press ended as a click. */
  readonly up: (event: React.PointerEvent) => boolean;
  readonly cancel: () => void;
}

/** `drawing`: the view shows a drag's square. Once it shows it no more, as after Escape, letting go of the pointer draws none. */
export function usePagePress(drawing: boolean, onClick: (at: PagePoint) => void, onDrag: (from: PagePoint) => void): PagePress {
  const told = useRef({ onClick, onDrag });
  told.current = { onClick, onDrag };
  const press = useMemo((): PagePress => {
    let from: PagePoint | null = null;
    let held: { readonly x: number; readonly y: number; readonly at: PagePoint; readonly since: number } | null = null;
    return {
      dragged: () => from,
      down: (event, at) => {
        from = null;
        held = { x: event.clientX, y: event.clientY, at, since: event.timeStamp };
      },
      move: (event) => {
        if (!held) return false;
        if (!isDrag(event, held)) return true;
        const { at } = held;
        held = null;
        from = at;
        told.current.onDrag(at);
        return false;
      },
      up: (event) => {
        const press = held;
        held = null;
        if (!press) return false;
        if (event.pointerType !== 'touch' || event.timeStamp - press.since < LONG_PRESS_MS) told.current.onClick(press.at);
        return true;
      },
      cancel: () => {
        held = null;
        from = null;
      },
    };
  }, []);
  useEffect(() => {
    if (!drawing) press.cancel();
  }, [press, drawing]);
  return press;
}
