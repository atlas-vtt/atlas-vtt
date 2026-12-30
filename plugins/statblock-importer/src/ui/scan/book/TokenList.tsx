import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../../i18n';
import { itemKey, tokenStatus } from '../../../scanJob/book/importList';
import type { DraftToken } from '../../../scanJob/book/bookDraft';
import { SegmentedControl, TooltipProvider } from '../../common/primitives';
import { usePageCount } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { useBookWork } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { TokenRingPicture } from './CropToken';
import { ListHead } from './ListHead';
import { EmptyTokens, TokenRow } from './TokenRow';
import { useMissing } from './useMissing';
import { HEAD_HEIGHT, useListRows, type ListRow } from './useListRows';
import type { TokenList as Listed } from './viewerState';
import { SCROLL_AREA } from '../../kit/scrollArea';

/** A token row's height: 80 px of token and 8 px of padding above and below (`_scan-art.scss`). */
const ROW_HEIGHT = 96;

/** The tokens still to import over those imported, each under a head once there are any of these. */
function sections(tokens: readonly DraftToken[], isDone: (token: DraftToken) => boolean): ListRow<DraftToken>[] {
  const row = (token: DraftToken): ListRow<DraftToken> => ({ kind: 'item', key: token.id, size: ROW_HEIGHT, item: token });
  const [waiting, done] = [tokens.filter((token) => !isDone(token)), tokens.filter(isDone)];
  if (done.length === 0) return waiting.map(row);
  return [
    ...(waiting.length > 0 ? [{ kind: 'head', key: 'waiting', size: HEAD_HEIGHT, says: t('list.toImport') } as const, ...waiting.map(row)] : []),
    { kind: 'head', key: 'done', size: HEAD_HEIGHT, says: t('list.imported') },
    ...done.map(row),
  ];
}

/**
 * The strip's tokens: those of the pages in view or all of the book's, as the tabs over them say, in the order of
 * their pages, those imported under those still to import. Only rows near the viewport mount, so books with hundreds of tokens render and scroll in constant time.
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

  // The row being named keeps its section until the typing ends: moved, it would lose the focus.
  const [naming, setNaming] = useState<{ readonly id: string; readonly done: boolean } | null>(null);
  const isDone = useCallback((token: DraftToken): boolean => (naming?.id === token.id ? naming.done : tokenStatus(draft, token) === 'imported'), [draft, naming]);
  const missing = useMissing();
  const list = useMemo(() => sections(tokens, isDone), [tokens, isDone]);
  const rows = useListRows(list, scroller);
  // A token drawn is scrolled into view, where its figure lands: in the whole book's list it takes its page's place.
  const drawn = useRef(draft.tokens.length);
  const newest = draft.tokens.at(-1)?.id;
  useEffect(() => {
    const added = draft.tokens.length > drawn.current;
    drawn.current = draft.tokens.length;
    const at = list.findIndex((row) => row.key === newest);
    if (added && at >= 0) rows.scrollToIndex(at);
  });

  const onShow = useCallback((page: number): void => dispatch({ type: 'goto', page, pageCount }), [dispatch, pageCount]);
  const onRename = useCallback((id: string, name: string, statblock?: string): void => work.book.edit({ type: 'renameToken', id, name, ...(statblock === undefined ? {} : { statblock }) }), [work]);
  const onNaming = useCallback((id: string | null): void => {
    const now = work.store.getState().draft;
    const token = now?.tokens.find((each) => each.id === id);
    setNaming(now && token ? { id: token.id, done: tokenStatus(now, token) === 'imported' } : null);
  }, [work]);
  const onAgain = useCallback((id: string): void => work.book.edit({ type: 'again', kind: 'token', id }), [work]);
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
                const listed = list[row.index];
                if (!listed) return null;
                if (listed.kind === 'head') return <ListHead key={row.key} says={listed.says} top={row.start} />;
                const token = listed.item;
                return (
                  <TokenRow
                    key={row.key}
                    token={token}
                    inView={pages.has(token.crop.page)}
                    importedAt={isDone(token) ? draft.imported[itemKey('token', token.id)]?.at ?? null : undefined}
                    missing={isDone(token) ? missing('token', token.id) : null}
                    top={row.start}
                    onShow={onShow}
                    onRename={onRename}
                    onNaming={onNaming}
                    onRemove={onRemove}
                    onAgain={onAgain}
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
