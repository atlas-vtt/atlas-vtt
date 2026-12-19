import React from 'react';
import { t } from '../../../i18n';
import { Skeleton, SkeletonGroup } from '../../common/primitives';
import { usePageCount } from '../../panel/PanelContext';
import { useExtractionState } from '../useExtraction';
import { useBookView } from './BookContext';
import { shownPages } from '../../read/pageView';
import { useStatblocksInView } from './shownStatblock';
import { StatblockCard } from './StatblockCard';
import { TokenList } from './TokenList';
import { templateOf } from './useTemplateFields';

/**
 * The strip beside the pages, of one width whatever it holds: one statblock of the pages in view (the
 * one whose box was hovered last, else the first) as Atlas's sheet draws it, or the book's tokens
 * (`TokenList`). A statblock starts at its top on every spread or page.
 */
export function Strip(): React.JSX.Element {
  const { viewer } = useBookView();
  const pageCount = usePageCount();
  const template = useExtractionState((state) => state.template);
  const kinds = useExtractionState((state) => state.kindTemplates);
  const inView = shownPages(viewer, pageCount);
  const { statblocks, shown: statblock } = useStatblocksInView();
  if (viewer.mode === 'tokens') {
    return (
      <aside className="asi-book-strip" data-tokens aria-label={t(viewer.tokenList === 'all' ? 'book.strip.allTokensLabel' : 'book.strip.tokensLabel')}>
        <TokenList />
      </aside>
    );
  }
  return (
    <aside className="asi-book-strip" aria-label={t('book.strip.label')}>
      <div key={`${inView.join(',')}|${statblock?.id ?? ''}`} className="asi-book-strip__scroller">
        {statblocks.length === 0 && <p className="asi-muted asi-book-strip__empty">{t('book.strip.empty')}</p>}
        {!template && statblocks.length > 0 && (
          <SkeletonGroup label={t('scan.fit.loading')} className="asi-book-card">
            <Skeleton shape="text" width="60%" />
            <Skeleton shape="text" width="90%" />
          </SkeletonGroup>
        )}
        {template && statblock && <StatblockCard key={statblock.id} statblock={statblock} template={templateOf(statblock, template.template.template, kinds)} />}
      </div>
    </aside>
  );
}
