import React from 'react';
import { t } from '../../../i18n';
import { itemKey } from '../../../scanJob/book/importList';
import { waitingIn } from '../../../scanJob/book/tokenGrid';
import { SegmentedControl } from '../../common/primitives';
import { useExtractionState } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { BookSaved } from './BookSaved';
import { OpenStatblock } from './OpenStatblock';
import { useShownStatblock } from './shownStatblock';
import { SideStage } from './SideStage';
import { StatblockList } from './StatblockList';
import { TokenList } from './TokenList';
import { OpenToken } from './OpenToken';
import { useOpenToken } from './useOpenToken';
import type { ViewerMode } from './viewerState';

/** What the strip lists and the pages take: the statblocks or the tokens, each with how many wait for the next import. */
function StripTabs(): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const { statblocks, tokens } = waitingIn(useDraft());
  const said = (name: string, count: number): string => (count > 0 ? t('list.tab.count', { name, count }) : name);
  return (
    <div className="asi-strip-tabs">
      <SegmentedControl<ViewerMode>
        compact
        ariaLabel={t('book.mode.label')}
        value={viewer.mode}
        onChange={(mode) => dispatch({ type: 'mode', mode })}
        options={[{ value: 'statblocks', label: said(t('book.mode.statblocks'), statblocks) }, { value: 'tokens', label: said(t('book.mode.tokens'), tokens) }]}
      />
    </div>
  );
}

/**
 * The strip beside the pages, of one width whatever it holds: the book's statblocks or its tokens as one list, what waits
 * for the next import over what earlier ones took, with what an import just did over it; or the one of them that is open,
 * in the list's place, with the way back at its head.
 */
export function Strip({ onUndo }: { readonly onUndo: () => void }): React.JSX.Element {
  const { viewer } = useBookView();
  const statblock = useShownStatblock();
  const token = useOpenToken(true);
  const ended = useExtractionState((state) => state.step === 'saved' && state.summary !== null);
  const tokens = viewer.mode === 'tokens';
  const open = tokens ? token?.key ?? null : statblock && itemKey('statblock', statblock.id);
  return (
    <aside className="asi-book-strip" aria-label={t(tokens ? 'book.strip.allTokensLabel' : 'list.label')}>
      <SideStage
        open={open}
        list={<>
          <StripTabs />
          {ended && <BookSaved onUndo={onUndo} />}
          {tokens ? <TokenList art /> : <StatblockList />}
        </>}
        one={tokens ? token && <OpenToken key={token.key} token={token} /> : statblock && <OpenStatblock key={statblock.id} statblock={statblock} />}
      />
    </aside>
  );
}
