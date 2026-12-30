import React, { useEffect } from 'react';
import { t } from '../../../i18n';
import { doubtText } from '../../../scanJob/doubt';
import { SegmentedControl, Skeleton, SkeletonGroup } from '../../common/primitives';
import { waitingFor } from '../../../scanJob/book/importList';
import { usePageCount } from '../../panel/PanelContext';
import { useExtractionState } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { ImportList } from './ImportList';
import { shownPages } from '../../read/pageView';
import { useStatblocksInView } from './shownStatblock';
import { Question } from './Question';
import { StatblockCard } from './StatblockCard';
import { TokenList } from './TokenList';
import { templateOf } from './useTemplateFields';
import type { StripSide } from './viewerState';

/** The strip's two sides: the statblock in view, and the import list with how many wait in it. */
function StripTabs(): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const { statblocks, tokens } = waitingFor(useDraft(), 'ticked');
  const count = statblocks.length + tokens.length;
  return (
    <div className="asi-token-tabs">
      <SegmentedControl<StripSide>
        compact
        ariaLabel={t('list.tabs')}
        value={viewer.side}
        onChange={(side) => dispatch({ type: 'side', side })}
        options={[{ value: 'statblock', label: t('list.tab.statblock') }, { value: 'list', label: count > 0 ? t('list.tab.count', { count }) : t('list.tab.list') }]}
      />
    </div>
  );
}

/**
 * The strip beside the pages, of one width whatever it holds: one statblock of the pages in view (the
 * one picked, else the first), or the one kept there, as Atlas's sheet draws it, with the question about it under it, the
 * import list (`ImportList`), or the book's tokens (`TokenList`). A statblock starts at its top on every spread or page. The one shown where none was picked stays, though
 * a reading finds another before it.
 */
export function Strip({ onUndo }: { readonly onUndo: () => void }): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const template = useExtractionState((state) => state.template);
  const kinds = useExtractionState((state) => state.kindTemplates);
  const nothingYet = useExtractionState((state) => state.draft?.schema !== undefined && state.draft.statblocks.length === 0);
  const inView = shownPages(viewer, pageCount);
  const { shown: statblock } = useStatblocksInView();
  const first = statblock !== null && statblock.id !== viewer.shown ? statblock.id : null;
  useEffect(() => {
    if (first !== null) dispatch({ type: 'settle', id: first });
  }, [first, dispatch]);
  // Boxed a moment ago: nothing of it is read yet.
  const reading = useExtractionState((state) => state.teach.state.phase.kind === 'reading') && statblock?.boxed === true && Object.keys(statblock.read).length === 0 && Object.keys(statblock.fields).length === 0;
  // Of a box without text nothing is there to show: no sheet of the others' empty lines stands for it.
  const unread = !reading && statblock !== null && Object.keys(statblock.fields).length === 0 ? statblock.doubts.find((doubt) => doubt.kind === 'box-not-read') : undefined;
  if (viewer.mode === 'tokens') {
    return (
      <aside className="asi-book-strip" data-tokens aria-label={t(viewer.tokenList === 'all' ? 'book.strip.allTokensLabel' : 'book.strip.tokensLabel')}>
        <TokenList />
      </aside>
    );
  }
  if (viewer.side === 'list') {
    return (
      <aside className="asi-book-strip" data-list aria-label={t('list.label')}>
        <StripTabs />
        <ImportList onUndo={onUndo} />
      </aside>
    );
  }
  return (
    <aside className="asi-book-strip" aria-label={t('book.strip.label')}>
      <StripTabs />
      <div key={`${viewer.pinned ? 'kept' : inView.join(',')}|${statblock?.id ?? ''}`} className="asi-book-strip__scroller">
        {statblock === null && <p className="asi-muted asi-book-strip__empty">{t(nothingYet ? 'print.boxFirst' : 'book.strip.empty')}</p>}
        {(!template || reading) && statblock !== null && (
          <SkeletonGroup label={t(template ? 'book.boxReading' : 'scan.fit.loading')} className="asi-book-card" data-included>
            <Skeleton shape="text" width="60%" />
            <Skeleton shape="text" width="90%" />
          </SkeletonGroup>
        )}
        {unread && <p className="asi-muted asi-book-strip__empty">{doubtText(unread)}</p>}
        {template && statblock && !reading && !unread && <StatblockCard key={statblock.id} statblock={statblock} template={templateOf(statblock, template.template.template, kinds)} />}
      </div>
      <Question />
    </aside>
  );
}
