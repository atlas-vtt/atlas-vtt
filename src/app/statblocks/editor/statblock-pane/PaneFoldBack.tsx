import React from 'react';
import { Minus } from 'lucide-react';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { usePaneEdit } from './paneEditContext';
import { t } from '../../../i18n';

/**
 * The minus at the top end of a section opened from its chip while it is
 * still empty: it folds the section back into its chip under the card, the
 * chip's plus undone.
 */
export function PaneFoldBack({ blockId, name }: { blockId: string; name: string }): React.JSX.Element {
  const pane = usePaneEdit();
  return (
    <LabelTooltip label={t('statblockEditor.foldNamed', { name })}>
      <button
        type="button"
        className="atlas-sb-pane-fold-back"
        onClick={() => {
          pane.stop(false);
          pane.setUnfolded(blockId, false);
        }}
      >
        <Minus aria-hidden="true" />
      </button>
    </LabelTooltip>
  );
}
