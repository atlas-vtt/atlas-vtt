import React from 'react';
import { t } from '../../../i18n';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { doubtText } from '../../../scanJob/doubt';
import { shownDoubts } from '../../../scanJob/book/doubts';
import { Button, Skeleton, SkeletonGroup } from '../../common/primitives';
import { usePageCount } from '../../panel/PanelContext';
import { usePageNumbers } from '../../read/PageNumbersContext';
import { shownPages } from '../../read/pageView';
import { useExtractionState, useTeaches } from '../useExtraction';
import { BackBar } from './BackBar';
import { useBookView } from './BookContext';
import { Question } from './Question';
import { StatblockCard } from './StatblockCard';
import { useFixActions, useOwnActions } from './useFixActions';
import { templateOf } from './useTemplateFields';
import { WhyButton } from './WhyButton';

/**
 * A statblock open in the strip: at its head the way back to the list, the way to its page, and All right, which confirms
 * every value as shown and keeps its place where nothing is left to check; then the statblock as Atlas's sheet draws it,
 * and the question about it at the foot. It stays whatever pages are in view, so art for it is picked from any of them.
 */
export function OpenStatblock({ statblock }: { readonly statblock: DraftStatblock }): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const template = useExtractionState((state) => state.template);
  const kinds = useExtractionState((state) => state.kindTemplates);
  const actions = useFixActions();
  const teaches = useTeaches();
  const own = useOwnActions();
  const { id, page } = statblock;
  // Boxed a moment ago: nothing of it is read yet.
  const reading = useExtractionState((state) => state.teach.state.phase.kind === 'reading') && statblock.boxed === true && Object.keys(statblock.read).length === 0 && Object.keys(statblock.fields).length === 0;
  // Of a box without text nothing is there to show: no sheet of the others' empty lines stands for it.
  const unread = !reading && Object.keys(statblock.fields).length === 0 ? statblock.doubts.find((doubt) => doubt.kind === 'box-not-read') : undefined;
  return (
    <>
      <BackBar to={t('book.mode.statblocks')}>
        <Button type="button" variant="ghost" size="sm" disabled={shownPages(viewer, pageCount).includes(page)} onClick={() => dispatch({ type: 'goto', page, pageCount, show: id })}>{t('book.pageLabel', { page: usePageNumbers().label(page) })}</Button>
        <WhyButton variant="ghost" size="sm" why={(teaches && !own) || shownDoubts(statblock).length > 0 ? null : t('book.allChecked')} onClick={() => actions.allRight(statblock)}>{t('ask.allRight')}</WhyButton>
      </BackBar>
      <div className="asi-book-strip__scroller">
        {(!template || reading) && (
          <SkeletonGroup label={t(template ? 'book.boxReading' : 'scan.fit.loading')} className="asi-book-card" data-included>
            <Skeleton shape="text" width="60%" />
            <Skeleton shape="text" width="90%" />
          </SkeletonGroup>
        )}
        {unread && <p className="asi-muted asi-book-strip__empty">{doubtText(unread)}</p>}
        {template && !reading && !unread && <StatblockCard statblock={statblock} template={templateOf(statblock, template.template.template, kinds)} />}
      </div>
      <Question />
    </>
  );
}
