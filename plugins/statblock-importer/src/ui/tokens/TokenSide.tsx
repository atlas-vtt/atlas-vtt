import React from 'react';
import { t } from '../../i18n';
import { useExtractionState } from '../scan/useExtraction';
import { useBookView } from '../scan/book/BookContext';
import { TokenList } from '../scan/book/TokenList';
import { TokenFoot } from './TokenFoot';
import { TokensSaved } from './TokensSaved';

interface TokenSideProps {
  /** The book makes tokens alone: what its import made is said in words of tokens. */
  readonly tokensOnly: boolean;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/**
 * The token tool's panel at the right of the pages, which comes and goes with the tool: the tokens of the whole book or
 * of the pages in view, and at its foot their count and Import. After an import what the import made takes their place,
 * and the foot the ways on from it.
 */
export function TokenSide({ tokensOnly, onOptions, onUndo }: TokenSideProps): React.JSX.Element {
  const { viewer } = useBookView();
  const saved = useExtractionState((state) => state.step === 'saved');
  const label = t(viewer.tokenList === 'all' ? 'book.strip.allTokensLabel' : 'book.strip.tokensLabel');
  return (
    // Docked beside the pages it runs up past the top row, and moves a floating panel as that row does.
    <aside className="asi-reader-end asi-token-side" aria-label={label} data-saved={saved || undefined} data-atlas-panel-drag="">
      {saved ? <TokensSaved tokensOnly={tokensOnly} onUndo={onUndo} /> : (
        <>
          <TokenList />
          <TokenFoot tokensOnly={tokensOnly} onOptions={onOptions} onUndo={onUndo} />
        </>
      )}
    </aside>
  );
}
