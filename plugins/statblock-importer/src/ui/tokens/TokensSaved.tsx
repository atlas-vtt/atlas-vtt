import React, { useCallback, useId, useMemo } from 'react';
import { t } from '../../i18n';
import type { DraftToken } from '../../scanJob/book/bookDraft';
import { Button } from '../common/primitives';
import { savedLines, savedTitle } from '../scan/book/BookSaved';
import { CropToken, TokenRingPicture } from '../scan/book/CropToken';
import { useBookWork, useExtractionState } from '../scan/useExtraction';
import { useShowTokens } from './useShowTokens';

/** The pictures the result shows at most: four rows of three; past that the last place counts the rest. */
const SHOWN = 12;
const NO_TOKENS: readonly DraftToken[] = [];

/** The tokens the import made or changed, else all of the book's that were ever imported, in the order of its pages, as pictures: those that do not fit counted in the last place. */
const TokenPictures = React.memo(function TokenPictures(): React.JSX.Element | null {
  const tokens = useExtractionState((state) => state.draft?.tokens ?? NO_TOKENS);
  const library = useExtractionState((state) => state.draft?.library);
  const files = useExtractionState((state) => state.draft?.saved);
  const last = useExtractionState((state) => state.lastImport);
  const sorted = useMemo(() => {
    const now = new Set([...(last?.made ?? []), ...(last?.changed.keys() ?? [])]);
    const inAtlas = library?.filter(({ of }) => of.kind === 'token') ?? [];
    const made = inAtlas.filter(({ tokenId }) => now.has(tokenId));
    // Without Atlas's library a token is a picture in the book's folder.
    const ids = new Set((made.length > 0 ? made : [...inAtlas, ...files?.filter(({ of }) => of.kind === 'token') ?? []]).map(({ of }) => of.id));
    return tokens.filter(({ id }) => ids.has(id)).toSorted((a, b) => a.crop.page - b.crop.page);
  }, [tokens, library, files, last]);
  if (sorted.length === 0) return null;
  const shown = sorted.length > SHOWN ? sorted.slice(0, SHOWN - 1) : sorted;
  const rest = sorted.length - shown.length;
  return (
    <TokenRingPicture className="asi-token-ring-picture">
      <ul className="asi-tokens-saved__pictures" aria-label={t('tokens.saved.pictures')}>
        {shown.map((token) => <li key={token.id}><CropToken token={token} label={token.name || t('book.token.unnamed')} /></li>)}
        {rest > 0 && <li className="asi-tokens-saved__more" aria-label={t('tokens.saved.more', { count: rest })}><span aria-hidden>{`+${rest}`}</span></li>}
      </ul>
    </TokenRingPicture>
  );
});

/**
 * What an import made, in the token panel in place of its list: what was made and where, the book's tokens shown, and
 * the way to see them in Atlas beside them; at the panel's foot, where Import stood, the way on (Done, which takes the
 * book up again) and the quiet way to take the import back.
 */
export const TokensSaved = React.memo(function TokensSaved({ tokensOnly, onUndo }: { tokensOnly: boolean; onUndo: () => void }): React.JSX.Element | null {
  const work = useBookWork();
  const summary = useExtractionState((state) => state.summary);
  const undoable = useExtractionState((state) => state.lastImport !== null);
  const showTokens = useShowTokens();
  const titleId = useId();
  const reopen = useCallback(() => work.book.reopen(), [work]);
  if (!summary) return null;
  return (
    <>
      <section className="asi-tokens-saved" aria-labelledby={titleId}>
        <div className="asi-tokens-saved__says">
          <h2 className="asi-tokens-saved__title" id={titleId}>{savedTitle(summary)}</h2>
          {savedLines(summary, tokensOnly).map((line) => <p key={line.text} className={line.muted ? 'asi-muted' : undefined}>{line.text}</p>)}
        </div>
        <TokenPictures />
        {showTokens && <Button type="button" variant="secondary" className="asi-tokens-saved__show" onClick={showTokens.open}>{t(showTokens.edits ? 'cut.editTokens' : 'book.saved.showTokens')}</Button>}
      </section>
      <div className="asi-token-foot">
        {undoable && <Button type="button" variant="ghost" size="sm" onClick={onUndo}>{t('undo.confirm')}</Button>}
        <Button type="button" variant="default" size="sm" className="asi-tokens-saved__done" onClick={reopen}>{t('tokens.saved.done')}</Button>
      </div>
    </>
  );
});
