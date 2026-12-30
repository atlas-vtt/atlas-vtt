import React from 'react';
import { t } from '../../i18n';
import { ImportButton } from '../scan/book/ImportButton';
import { useExtractionState } from '../scan/useExtraction';

interface TokenFootProps {
  /** The book makes tokens alone: its Import takes its tokens, and offers no scopes. */
  readonly tokensOnly: boolean;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/** The foot of the token panel: how many tokens the book has and the one way to import them, the list's own actions. */
export const TokenFoot = React.memo(function TokenFoot({ tokensOnly, onOptions, onUndo }: TokenFootProps): React.JSX.Element {
  const count = useExtractionState((state) => state.draft?.tokens.length ?? 0);
  return (
    <div className="asi-token-foot">
      <span className="asi-token-count">{t('tokens.count', { count })}</span>
      <ImportButton scope="tokens" tokensOnly={tokensOnly} onOptions={onOptions} onUndo={onUndo} />
    </div>
  );
});
