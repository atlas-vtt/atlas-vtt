import { useMemo } from 'react';
import { useSpreadMover } from '../tools/toolHosts';

interface Finger {
  readonly x: number;
  readonly y: number;
}

/** Two fingers on a page a tool draws on: they pan and zoom the spread, as on a map. */
export interface TwoFingers {
  /** A finger came down: whether two lie on the page now, and no stroke is drawn. */
  readonly down: (event: React.PointerEvent) => boolean;
  /** Whether the move was the two fingers'. */
  readonly move: (event: React.PointerEvent) => boolean;
  /** A finger went; whether it was one of two, the other of which draws nothing until it goes too. */
  readonly up: (event: React.PointerEvent) => boolean;
}

export function useTwoFingers(): TwoFingers {
  const moverNow = useSpreadMover();
  return useMemo((): TwoFingers => {
    const fingers = new Map<number, Finger>();
    let two = false;
    const pair = (): { readonly middle: Finger; readonly apart: number } | null => {
      const [a, b] = [...fingers.values()];
      return a && b ? { middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) } : null;
    };
    return {
      down: (event) => {
        if (event.pointerType !== 'touch') return false;
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        two ||= fingers.size > 1;
        return two;
      },
      move: (event) => {
        if (!fingers.has(event.pointerId)) return false;
        if (!two) {
          // Where it is once a second one comes.
          fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
          return false;
        }
        const before = pair();
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const now = pair();
        const mover = moverNow();
        const view = event.currentTarget.closest('.asi-book-spread')?.getBoundingClientRect();
        if (!before || !now || !mover || !view) return true;
        mover.panBy(before.middle.x - now.middle.x, before.middle.y - now.middle.y);
        mover.zoomBy(Math.log2(now.apart / before.apart), { x: now.middle.x - view.left, y: now.middle.y - view.top });
        return true;
      },
      up: (event) => {
        const was = two;
        fingers.delete(event.pointerId);
        if (fingers.size === 0) two = false;
        return was;
      },
    };
  }, [moverNow]);
}
