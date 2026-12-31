import React from 'react';
import { t } from '../../i18n';
import { useExtractionState } from '../scan/useExtraction';
import { TokenList } from '../scan/book/TokenList';
import { OpenToken } from '../scan/book/OpenToken';
import { SideStage } from '../scan/book/SideStage';
import { useOpenToken } from '../scan/book/useOpenToken';
import { TokenFoot } from './TokenFoot';
import { TokensSaved } from './TokensSaved';

interface TokenSideProps {
  /** The book makes tokens alone: what its import made is said in words of tokens. */
  readonly tokensOnly: boolean;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/**
 * The token tool's panel at the right of the pages, which comes and goes with the tool: the book's tokens, or the one of
 * them that is open, and at its foot their count and Import. After an import what the import made takes their place,
 * and the foot the ways on from it.
 */
export const TokenSide = React.memo(function TokenSide({ tokensOnly, onOptions, onUndo }: TokenSideProps): React.JSX.Element {
  const saved = useExtractionState((state) => state.step === 'saved');
  const token = useOpenToken(false);
  return (
    // Docked beside the pages it runs up past the top row, and moves a floating panel as that row does.
    <aside className="asi-reader-end asi-token-side" aria-label={t('book.strip.allTokensLabel')} data-saved={saved || undefined} data-atlas-panel-drag="">
      {saved ? <TokensSaved tokensOnly={tokensOnly} onUndo={onUndo} /> : (
        <>
          <SideStage open={token?.key ?? null} list={<TokenList />} one={token && <OpenToken key={token.key} token={token} opens={false} />} />
          <TokenFoot tokensOnly={tokensOnly} onOptions={onOptions} onUndo={onUndo} />
        </>
      )}
    </aside>
  );
});
