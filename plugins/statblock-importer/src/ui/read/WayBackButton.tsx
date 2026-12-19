import React from 'react';
import { Undo2 } from 'lucide-react';
import { t } from '../../i18n';
import { Button, LabelTooltip } from '../common/primitives';
import { usePageNumbers } from './PageNumbersContext';
import { useReader } from './ReaderContext';

/** Back to where the reader was before its last jump, there only while there is somewhere to go back to. */
export function WayBackButton(): React.JSX.Element | null {
  const { way } = useReader();
  const numbers = usePageNumbers();
  if (!way || way.backTo === null) return null;
  const label = t('reader.back', { page: numbers.label(way.backTo) });
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-reader-bar__back" aria-label={label} onClick={() => way.back()}>
        <Undo2 aria-hidden />
      </Button>
    </LabelTooltip>
  );
}
