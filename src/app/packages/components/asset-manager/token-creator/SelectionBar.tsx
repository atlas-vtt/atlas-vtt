import React from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../../primitives/button';
import { LabelTooltip } from '../../primitives/tooltip';
import { Skeleton } from '../../primitives/Skeleton';
import type { TokenPreviewsApi } from './useTokenPreviews';
import { t } from '../../../../i18n';

/** Over the previews: how many of them are selected, and what selects or removes them. */
export function SelectionBar({ previews, removes, settling, inert }: {
  previews: TokenPreviewsApi;
  /** Offers to take the selected ones out of the creator; not for tokens of the library, which that would seem to delete. */
  removes: boolean;
  /** Which previews are still to be saved is not known yet: the bar counts none and holds its place. */
  settling: boolean;
  inert: boolean;
}): React.JSX.Element {
  const total = previews.previews.length;
  const count = previews.selectedIds.length;
  return (
    <div className="atlas-token-creator__selection" role="group" aria-label={t('creator.selection')} inert={inert || settling}>
      <span className="atlas-token-creator__selection-count">
        {settling ? <Skeleton shape="text" width="8em" /> : t('creator.selectedOf', { count, total })}
      </span>
      <Button variant="ghost" size="sm" onClick={previews.selectAll} disabled={settling || count === total}>{t('creator.all')}</Button>
      <Button variant="ghost" size="sm" onClick={previews.deselectAll} disabled={settling || count === 0}>{t('creator.none')}</Button>
      {removes && <LabelTooltip label={t('creator.removeSelected')}>
        <Button variant="ghost" size="sm" className="atlas-token-creator__danger" onClick={previews.removeSelected} disabled={settling || count === 0}>
          <Trash2 />
          <span>{t('common.remove')}</span>
        </Button>
      </LabelTooltip>}
    </div>
  );
}
