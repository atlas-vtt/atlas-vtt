import React from 'react';
import { t } from '../../i18n';
import { useExtractionState } from '../scan/useExtraction';
import { useBookView } from '../scan/book/BookContext';
import { BookSaved } from '../scan/book/BookSaved';
import { TokenList } from '../scan/book/TokenList';

interface TokenSideProps {
  /** The book makes tokens alone: what its import made is said in words of tokens. */
  readonly tokensOnly: boolean;
  readonly onUndo: () => void;
}

/**
 * The token tool's list where the reader's side panel stands: the tokens of the pages in view or of the whole book.
 * After an import it says what the import made, with the way back to the list and to take the import back.
 */
export function TokenSide({ tokensOnly, onUndo }: TokenSideProps): React.JSX.Element {
  const { viewer } = useBookView();
  const saved = useExtractionState((state) => state.step === 'saved');
  const label = t(viewer.tokenList === 'all' ? 'book.strip.allTokensLabel' : 'book.strip.tokensLabel');
  return (
    <aside className="asi-reader-side asi-token-side" aria-label={label} data-saved={saved || undefined}>
      {saved ? <BookSaved tokensOnly={tokensOnly} onUndo={onUndo} /> : <TokenList />}
    </aside>
  );
}
