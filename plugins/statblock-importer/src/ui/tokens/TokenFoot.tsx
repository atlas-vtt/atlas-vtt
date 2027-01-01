import React from 'react';
import { t } from '../../i18n';
import { ImportButton } from '../scan/book/ImportButton';
import { waitingFor } from '../../scanJob/book/importList';
import { useExtractionState } from '../scan/useExtraction';

interface TokenFootProps {
  /** The book makes tokens alone: its Import takes its tokens, and nothing else. */
  readonly tokensOnly: boolean;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/** The foot of the token panel: how many tokens wait and the one way to import them, the list's own actions. */
export const TokenFoot = React.memo(function TokenFoot({ tokensOnly, onOptions, onUndo }: TokenFootProps): React.JSX.Element {
  const count = useExtractionState((state) => (state.draft ? waitingFor(state.draft, 'tokens').tokens.length : 0));
  return (
    <div className="asi-token-foot">
      <span className="asi-token-count">{t('list.count', { count })}</span>
      <ImportButton of="tokens" tokensOnly={tokensOnly} onOptions={onOptions} onUndo={onUndo} />
    </div>
  );
});
