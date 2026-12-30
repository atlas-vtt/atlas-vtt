import React, { useCallback } from 'react';
import { LayoutGrid, Pencil, Undo2 } from 'lucide-react';
import { t } from '../../i18n';
import { Button, LabelTooltip } from '../common/primitives';
import { savedTitle } from '../scan/book/BookSaved';
import { ImportButton } from '../scan/book/ImportButton';
import { useBookWork, useExtractionState } from '../scan/useExtraction';
import { useShowTokens } from './useShowTokens';

interface TokenBarEndProps {
  /** The book makes tokens alone: its Import takes its tokens, and offers no scopes. */
  readonly tokensOnly: boolean;
  /** The token panel, a sheet over the pages here, is open. */
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/**
 * The token tool at the end of a compact reader's bar, where its panel is a sheet: the sheet's button with the count,
 * Import, and after an import, while the sheet that says what it made is closed, what it made with the ways to take it
 * back, to see it in Atlas and on.
 */
export const TokenBarEnd = React.memo(function TokenBarEnd({ tokensOnly, open, onOpen, onOptions, onUndo }: TokenBarEndProps): React.JSX.Element {
  const count = useExtractionState((state) => state.draft?.tokens.length ?? 0);
  const work = useBookWork();
  const summary = useExtractionState((state) => (state.step === 'saved' ? state.summary : null));
  const undoable = useExtractionState((state) => state.lastImport !== null);
  const showTokens = useShowTokens();
  const toggleOpen = useCallback(() => onOpen(!open), [onOpen, open]);
  const reopen = useCallback(() => work.book.reopen(), [work]);
  const told = summary !== null && !open;
  const sheet = t(open ? 'reader.side.tokensHide' : 'reader.side.tokensShow');
  const undo = t('undo.confirm');
  const show = t(showTokens?.edits ? 'cut.editTokens' : 'book.saved.showTokens');
  return (
    <>
      <LabelTooltip label={sheet} describe>
        <Button type="button" variant="ghost" size="sm" className="asi-token-sheet-button" aria-expanded={open} onClick={toggleOpen}>
          {t('tokens.sheet', { count })}
        </Button>
      </LabelTooltip>
      {told && <span className="asi-token-count" data-told="">{savedTitle(summary)}</span>}
      {told && undoable && (
        <LabelTooltip label={undo}>
          <Button type="button" variant="ghost" size="icon" className="asi-token-undo" aria-label={undo} onClick={onUndo}><Undo2 aria-hidden /></Button>
        </LabelTooltip>
      )}
      {told && showTokens && (
        <LabelTooltip label={show}>
          <Button type="button" variant="ghost" size="icon" className="asi-token-show" aria-label={show} onClick={showTokens.open}>{showTokens.edits ? <Pencil aria-hidden /> : <LayoutGrid aria-hidden />}</Button>
        </LabelTooltip>
      )}
      {/* Its menu, the options and Undo import, is at the sheet's foot: the bar has room for the press alone. After an
          import the way on stands in its place, at the sheet's foot while the sheet is open. */}
      {summary === null && <ImportButton scope="tokens" tokensOnly={tokensOnly} bare onOptions={onOptions} onUndo={onUndo} />}
      {told && <Button type="button" variant="default" size="sm" onClick={reopen}>{t('tokens.saved.done')}</Button>}
    </>
  );
});
