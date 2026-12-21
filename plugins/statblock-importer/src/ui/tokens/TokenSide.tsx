import React from 'react';
import { t } from '../../i18n';
import { useExtractionState } from '../scan/useExtraction';
import { TokenList } from '../scan/book/TokenList';
import type { TokenList as TokenListMode } from '../scan/book/viewerState';
import { TokenFoot } from './TokenFoot';
import { TokensSaved } from './TokensSaved';

interface TokenSideProps {
  /** The book makes tokens alone: what its import made is said in words of tokens. */
  readonly tokensOnly: boolean;
  readonly tokenList: TokenListMode;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/**
 * The token tool's panel at the right of the pages, which comes and goes with the tool: the tokens of the whole book or
 * of the pages in view, and at its foot their count and Import. After an import what the import made takes their place,
 * and the foot the ways on from it.
 */
export const TokenSide = React.memo(function TokenSide({ tokensOnly, tokenList, onOptions, onUndo }: TokenSideProps): React.JSX.Element {
  const saved = useExtractionState((state) => state.step === 'saved');
  const label = t(tokenList === 'all' ? 'book.strip.allTokensLabel' : 'book.strip.tokensLabel');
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
});
