import { useEffect, type RefObject } from 'react';
import { templateBlock } from '../../model/templateHeader';
import type { StatblockTemplate } from '../../model/templateTypes';
import { boundField } from '../../model/treeQueries';
import { useHostMarks } from './sheetMarks';

/** The values of a block, which tell the host themselves which value is under the pointer (`useHostSlot`). */
const OWN_HOVER = '.atlas-sb-pane-slot, .atlas-sb-field-hover';

/**
 * The pointer anywhere else on a block of a plugin's sheet, its label or a part it works out (a challenge rating's
 * experience): the host hears the field the block is bound to, as over its values. Nothing beside a note.
 */
export function useHostBlockHover(cardRef: RefObject<HTMLElement | null>, template: StatblockTemplate): void {
  const host = useHostMarks();
  useEffect(() => {
    const card = cardRef.current;
    if (!host || !card) return undefined;
    const over = (event: PointerEvent): void => {
      const target = event.target as Element | null;
      if (typeof target?.closest !== 'function' || target.closest(OWN_HOVER)) return;
      const id = target.closest('[data-block-id]')?.getAttribute('data-block-id');
      const block = id ? templateBlock(template, id) : null;
      host.hover((block && boundField(block)) ?? null);
    };
    const leave = (): void => host.hover(null);
    card.addEventListener('pointerover', over);
    card.addEventListener('pointerleave', leave);
    return () => {
      card.removeEventListener('pointerover', over);
      card.removeEventListener('pointerleave', leave);
    };
  }, [host, cardRef, template]);
}
