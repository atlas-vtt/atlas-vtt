import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { t } from '../../../i18n';
import { observeScrollerRect } from '../../common/observeScrollerRect';
import { SegmentedControl, TooltipProvider } from '../../common/primitives';
import { usePageCount } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { useBookWork } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { TokenRingPicture } from './CropToken';
import { EmptyTokens, TokenRow } from './TokenRow';
import type { TokenList as Listed } from './viewerState';
import { SCROLL_AREA } from '../../kit/scrollArea';

/** A token row's height (80 px token + 8 px padding top and bottom) and the gap between rows (`_scan-art.scss`). */
const ROW_HEIGHT = 96;
const ROW_GAP = 4;
const INITIAL_RECT = { width: 260, height: 600 };
const observeTokenScroller = observeScrollerRect(INITIAL_RECT);

/**
 * The strip's tokens: those of the pages in view or all of the book's, as the tabs over them say, in the order of
 * their pages. Only rows near the viewport mount, so books with hundreds of tokens render and scroll in constant time.
 * The list of one spread starts at its top; the list of all keeps its place as the pages turn.
 */
export function TokenList(): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const work = useBookWork();
  const draft = useDraft();
  const pageCount = usePageCount();
  const scroller = useRef<HTMLDivElement>(null);
  const inView = shownPages(viewer, pageCount);
  const inViewKey = inView.join(',');
  const pages = useMemo(() => new Set(inViewKey ? inViewKey.split(',').map(Number) : []), [inViewKey]);
  const all = viewer.tokenList === 'all';
  const sortedAll = useMemo(() => draft.tokens.toSorted((a, b) => a.crop.page - b.crop.page), [draft.tokens]);
  const tokens = useMemo(() => (all ? sortedAll : draft.tokens.filter((token) => pages.has(token.crop.page))), [all, sortedAll, draft.tokens, pages]);
  const empty = all ? 'book.strip.noTokens' : inView.length > 1 ? 'book.strip.emptyTokens' : 'book.strip.emptyTokensPage';

  const scrollResetKey = all ? 'all' : inViewKey;
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [scrollResetKey]);

  const rows = useVirtualizer({
    count: tokens.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    gap: ROW_GAP,
    overscan: 2,
    initialRect: INITIAL_RECT,
    observeElementRect: observeTokenScroller,
    getItemKey: (index) => tokens[index]?.id ?? index,
  });
  // A token drawn is scrolled into view, where its figure lands: in the whole book's list it takes its page's place.
  const drawn = useRef(draft.tokens.length);
  const newest = draft.tokens.at(-1)?.id;
  useEffect(() => {
    const added = draft.tokens.length > drawn.current;
    drawn.current = draft.tokens.length;
    const at = tokens.findIndex((token) => token.id === newest);
    if (added && at >= 0) rows.scrollToIndex(at);
  });

  const onShow = useCallback((page: number): void => dispatch({ type: 'goto', page, pageCount }), [dispatch, pageCount]);
  const onRename = useCallback((id: string, name: string): void => work.book.edit({ type: 'renameToken', id, name }), [work]);
  const onRemove = useCallback((id: string): void => work.book.edit({ type: 'removeToken', id }), [work]);

  return (
    <TooltipProvider delayDuration={300}>
      <TokenRingPicture className="asi-token-ring-picture">
        <div className="asi-token-tabs">
          <SegmentedControl<Listed>
            compact
            ariaLabel={t('book.tokens.list')}
            value={viewer.tokenList}
            onChange={(list) => dispatch({ type: 'tokenList', list })}
            options={[{ value: 'all', label: t('book.tokens.all') }, { value: 'pages', label: t(inView.length > 1 ? 'book.tokens.onPages' : 'book.tokens.onPage') }]}
          />
        </div>
        <div ref={scroller} className={`asi-book-strip__scroller asi-token-list ${SCROLL_AREA}`}>
          {tokens.length === 0 ? (
            <EmptyTokens says={t(empty)} />
          ) : (
            <div className="asi-token-list__track" style={{ height: rows.getTotalSize() }}>
              {rows.getVirtualItems().map((row) => {
                const token = tokens[row.index];
                if (!token) return null;
                return (
                  <TokenRow
                    key={row.key}
                    token={token}
                    inView={pages.has(token.crop.page)}
                    top={row.start}
                    onShow={onShow}
                    onRename={onRename}
                    onRemove={onRemove}
                  />
                );
              })}
            </div>
          )}
        </div>
      </TokenRingPicture>
    </TooltipProvider>
  );
}
