import React from 'react';
import { t } from '../../i18n';
import { useDraft } from '../scan/book/BookContext';
import { ImportButton } from '../scan/book/ImportButton';

interface TokenFootProps {
  /** The book makes tokens alone: its Import takes its tokens, and offers no scopes. */
  readonly tokensOnly: boolean;
  readonly onOptions: () => void;
  readonly onUndo: () => void;
}

/** The foot of the token panel: how many tokens the book has and the one way to import them, the list's own actions. */
export function TokenFoot({ tokensOnly, onOptions, onUndo }: TokenFootProps): React.JSX.Element {
  const draft = useDraft();
  return (
    <div className="asi-token-foot">
      <span className="asi-token-count">{t('tokens.count', { count: draft.tokens.length })}</span>
      <ImportButton tokensOnly={tokensOnly} onOptions={onOptions} onUndo={onUndo} />
    </div>
  );
}
