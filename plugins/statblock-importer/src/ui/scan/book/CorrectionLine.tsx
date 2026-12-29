import React from 'react';
import { t } from '../../../i18n';
import type { CorrectionResult } from '../../../ownSchema/correctionResult';
import { nextStatblock } from '../../../scanJob/book/nextStatblock';
import { statblockAt } from '../../../scanJob/book/ground';
import { Button } from '../../common/primitives';
import { usePageCount } from '../../panel/PanelContext';
import { useBookWork } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';

/** What the last correction did on a book read by its own print: how many statblocks it changed, with the ways to them and back. */
export function CorrectionLine({ result }: { result: CorrectionResult }): React.JSX.Element {
  const { history, teacher } = useBookWork();
  const draft = useDraft();
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const own = statblockAt(draft.statblocks, result.correction.statblock)?.id ?? null;
  const others = result.changed.filter((id) => id !== own);
  const show = (): void => {
    const next = nextStatblock(draft, viewer, (statblock) => others.includes(statblock.id));
    if (next) dispatch({ type: 'goto', page: next.page, pageCount, show: next.statblockId });
  };
  /** The whole step while nothing was done since; else the correction alone. */
  const takeBack = (): void => {
    if (history?.endsWith(result.correction)) history.undo();
    else void teacher?.uncorrect(result.correction);
  };
  return (
    <div className="asi-book-status asi-book-status--fix" role="status">
      <span>{result.changed.length > 0 ? t('mark.changed', { count: result.changed.length }) : t('mark.nothing')}</span>
      {others.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={show}>{t('fix.show')}</Button>}
      <Button type="button" variant="ghost" size="sm" onClick={takeBack}>{t('fix.undo')}</Button>
    </div>
  );
}

/** What pointing at a token's number asks for, with the word that the book prints none. */
export function TokenPointLine({ field, name, onNone }: { field: string; name: string; onNone: () => void }): React.JSX.Element {
  return (
    <div className="asi-book-status asi-book-status--fix" role="status">
      <span>{t('token.pointHint', { field, name })}</span>
      <Button type="button" variant="ghost" size="sm" onClick={onNone}>{t('token.notInBook')}</Button>
    </div>
  );
}
