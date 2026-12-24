import { useLayoutEffect, useState, type RefObject } from 'react';

type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width' | 'height'>;

/** The gap, in screen pixels, between the line over the spread and a box's actions moved below it. */
const GAP = 4;

/**
 * How far, in screen pixels, a box's actions centred on its top edge (`box`) at their size (`actions`) move down to
 * clear the line over the spread (`status`); 0 where it does not cover them.
 */
export function dropUnderStatus(box: Edges, actions: Edges, status: Edges): number {
  const left = box.left + (box.width - actions.width) / 2;
  const top = box.top - actions.height / 2;
  const covered = left < status.right && left + actions.width > status.left && top < status.bottom && top + actions.height > status.top;
  return covered ? status.bottom + GAP - top : 0;
}

/**
 * How far, in the box's own pixels, a shown box's `actions` move down from its top edge so the line over the spread
 * leaves them free; it is looked at again when that line comes or goes and when the spread pans.
 */
export function useClearOfStatus(actions: RefObject<HTMLElement | null>, shown: boolean): number {
  const [drop, setDrop] = useState(0);
  useLayoutEffect(() => {
    const element = actions.current;
    const box = element?.parentElement;
    const spread = element?.closest('.asi-book__spread');
    if (!shown || !element || !box || !spread) {
      setDrop(0);
      return undefined;
    }
    const look = (): void => {
      const status = spread.querySelector(':scope > .asi-book-status');
      const rect = box.getBoundingClientRect();
      // The pages' layer is scaled while a zoom glides: the move is in the box's pixels, not the screen's.
      const scale = box.offsetHeight > 0 && rect.height > 0 ? rect.height / box.offsetHeight : 1;
      setDrop(status ? dropUnderStatus(rect, element.getBoundingClientRect(), status.getBoundingClientRect()) / scale : 0);
    };
    look();
    const lines = new MutationObserver(look);
    lines.observe(spread, { childList: true });
    spread.addEventListener('scroll', look, { capture: true, passive: true });
    return () => {
      lines.disconnect();
      spread.removeEventListener('scroll', look, { capture: true });
    };
  }, [actions, shown]);
  return drop;
}
