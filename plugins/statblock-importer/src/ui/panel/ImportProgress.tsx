import React, { useEffect } from 'react';
import { t } from '../../i18n';
import { ProgressBar } from '../common/primitives';
import { useHoldKeys } from '../read/useHoldKeys';
import { useExtractionStateOr } from '../scan/useExtraction';
import { usePanel } from './PanelContext';

const ZERO = { done: 0, total: 0 } as const;

/**
 * An import under way, over the whole book: what is imported, how far it is, and nothing of the book or its panel to be
 * pressed or keyed until it ends, since the book it writes from must stay as it was when the import began, and stay
 * shown to tell how it ended.
 */
export function ImportProgress({ done, total, tokensOnly }: { done?: number; total?: number; tokensOnly: boolean }): React.JSX.Element {
  const { keys, hold } = usePanel();
  useHoldKeys(keys, true);
  useEffect(() => hold(), [hold]);
  const live = useExtractionStateOr((state) => (state.saving.kind === 'saving' ? state.saving : ZERO), ZERO);
  const shownDone = done ?? live.done;
  const shownTotal = total ?? live.total;
  const title = t(tokensOnly ? 'tokens.importing.title' : 'book.importing.title');
  const count = shownTotal > 0 ? t('book.importing.count', { done: shownDone, total: shownTotal }) : t('book.importing.starting');
  return (
    <div className="asi-import-progress" role="status" aria-live="polite">
      <div className="asi-import-progress__window">
        <h2 className="asi-import-progress__title">{title}</h2>
        <ProgressBar className="asi-import-progress__bar" value={shownDone} max={shownTotal} label={title} valueText={count} />
        <p className="asi-import-progress__count">{count}</p>
      </div>
    </div>
  );
}
