/** The template editor's menu on empty card space (spec §5.4). */

import { tidy, type SurfaceAction } from '../../interaction/surfaceActions';
import { shortcutText } from '../shortcutText';
import { t } from '../../../../i18n';

export interface EmptyCardInput {
  canPaste: boolean;
  addAtEnd: () => void;
  pasteAtEnd: () => void;
}

/** A right-click on the card where no block is. */
export function emptyCardMenu(input: EmptyCardInput): SurfaceAction[] {
  return tidy([
    { kind: 'item', id: 'add-at-end', label: t('templateEditor.addAtEnd'), icon: 'plus', hint: '/', run: input.addAtEnd },
    ...(input.canPaste ? [{ kind: 'item', id: 'paste-at-end', label: t('templateEditor.pasteAtEnd'), icon: 'clipboard-paste', hint: shortcutText(['Mod'], 'V'), run: input.pasteAtEnd } satisfies SurfaceAction] : []),
  ]);
}
