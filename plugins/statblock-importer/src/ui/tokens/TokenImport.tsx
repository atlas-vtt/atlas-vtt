import React from 'react';
import { t } from '../../i18n';
import { Button } from '../common/primitives';
import { useDraft } from '../scan/book/BookContext';
import { savedTitle } from '../scan/book/BookSaved';
import { ImportButton } from '../scan/book/ImportButton';
import { useExtractionState } from '../scan/useExtraction';
import { useShowTokens } from './useShowTokens';

interface TokenImportProps {
  /** The book makes tokens alone: its Import takes its tokens, and offers no scopes. */
  readonly tokensOnly: boolean;
  /** The tool's list shows, which says what an import made on its own. */
  readonly listShown: boolean;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/**
 * How many tokens the book has and the one way to import them, in the reader's bar while the token tool is on. After an
 * import, while the list that says what it made is closed, the bar says it instead, with the way to take it back.
 */
export function TokenImport({ tokensOnly, listShown, onOptions, onUndo }: TokenImportProps): React.JSX.Element {
  const draft = useDraft();
  const summary = useExtractionState((state) => (state.step === 'saved' ? state.summary : null));
  const undoable = useExtractionState((state) => state.lastImport !== null);
  const showTokens = useShowTokens();
  const told = summary !== null && !listShown;
  return (
    <>
      <span className="asi-token-count" data-told={told || undefined}>{told ? savedTitle(summary) : t('tokens.count', { count: draft.tokens.length })}</span>
      {told && showTokens && <Button type="button" variant="ghost" size="sm" className="asi-token-show" onClick={showTokens}>{t('book.saved.showTokens')}</Button>}
      {told && undoable && <Button type="button" variant="ghost" size="sm" className="asi-token-undo" onClick={onUndo}>{t('undo.confirm')}</Button>}
      <ImportButton tokensOnly={tokensOnly} onOptions={onOptions} onUndo={onUndo} />
    </>
  );
}
