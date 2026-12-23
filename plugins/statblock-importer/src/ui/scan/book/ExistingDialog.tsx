import React from 'react';
import { CopyCheck } from 'lucide-react';
import { collectionName } from '../../../atlas/atlasLibrary';
import { formatList, t } from '../../../i18n';
import type { ExistingAnswer, Matches } from '../../../scanJob/book/existingMatches';
import { Dialog } from '../../common/Dialog';
import { Button } from '../../common/primitives';
import { useAtlas, usePanel } from '../../panel/PanelContext';
import { useHoldKeys } from '../../read/useHoldKeys';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useDraft } from './BookContext';

const NONE: Matches = [];

/**
 * Asked once when a save would write statblocks, with their tokens, that an earlier import made and
 * the book no longer records: replace them in place (the default), keep both, or leave them out of
 * this save. Closing it writes nothing.
 */
export function ExistingDialog(): React.JSX.Element {
  const work = useBookWork();
  const draft = useDraft();
  const tokens = useAtlas()?.tokens ?? null;
  const matches = useExtractionState((state) => (state.saving.kind === 'asking' ? state.saving.matches : NONE));
  const answer = (choice: ExistingAnswer) => (): void => void work.book.answer(choice);
  useHoldKeys(usePanel().keys, matches.length > 0);
  const inLibrary = matches.some((match) => match.token !== null);
  const collection = inLibrary ? collectionName(tokens, draft.collectionId) : null;
  const where = formatList([draft.folder || t('existing.rootFolder'), ...(collection ? [collection] : [])]);
  return (
    <Dialog
      open={matches.length > 0}
      className="asi-dialog--confirm asi-existing-dialog"
      title={t('existing.title')}
      icon={CopyCheck}
      onClose={answer('cancel')}
      footer={<>
        <Button type="button" variant="outline" size="sm" onClick={answer('cancel')}>{t('undo.cancel')}</Button>
        <Button type="button" variant="outline" size="sm" onClick={answer('skip')}>{t('existing.skip')}</Button>
        <Button type="button" variant="outline" size="sm" onClick={answer('keepBoth')}>{t('existing.keepBoth')}</Button>
        <Button type="button" variant="default" size="sm" onClick={answer('replace')}>{t('existing.replace')}</Button>
      </>}
    >
      <p className="asi-dialog__message">{t('existing.statblocks', { count: matches.length, where })}</p>
      <ul className="asi-dialog__list asi-existing__names">
        {matches.map((match) => <li key={`${match.kind}:${match.id}`}>{match.name}</li>)}
      </ul>
      <p className="asi-dialog__message asi-muted">{t('existing.hint')}</p>
    </Dialog>
  );
}
