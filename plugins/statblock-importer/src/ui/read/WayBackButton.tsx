import React from 'react';
import { Undo2 } from 'lucide-react';
import { t } from '../../i18n';
import { Button, LabelTooltip } from '../common/primitives';
import { usePageNumbers } from './PageNumbersContext';
import { useReader } from './ReaderContext';

/**
 * Back to where the reader was before its last jump, there only while there is somewhere to go back to. It stands in
 * the row beside the page steps, in a room kept for it where the bar may wrap, so coming and going it moves nothing of
 * that bar (`_way-back.scss`).
 */
export function WayBackButton(): React.JSX.Element | null {
  const { way } = useReader();
  const numbers = usePageNumbers();
  if (!way) return null;
  const label = way.backTo === null ? null : t('reader.back', { page: numbers.label(way.backTo) });
  return (
    <span className="asi-reader-bar__way">
      {label && (
        <LabelTooltip label={label}>
          <Button type="button" variant="ghost" size="icon" className="asi-reader-bar__back" aria-label={label} onClick={() => way.back()}>
            <Undo2 aria-hidden />
          </Button>
        </LabelTooltip>
      )}
    </span>
  );
}
