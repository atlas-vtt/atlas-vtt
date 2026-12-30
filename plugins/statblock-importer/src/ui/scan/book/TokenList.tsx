import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { X } from 'lucide-react';
import { t } from '../../../i18n';
import type { DraftToken } from '../../../scanJob/book/bookDraft';
import { BackgroundButton, TouchUpButton } from '../../cut/CutButtons';
import { point, type CutOwner } from '../../cut/cutStage';
import { useCutStage, useFigureOutcome } from '../../cut/useCut';
import { observeScrollerRect } from '../../common/observeScrollerRect';
import { Button, LabelTooltip, SegmentedControl, TooltipProvider } from '../../common/primitives';
import { useBookSession, usePageCount } from '../../panel/PanelContext';
import { focusPages } from '../../read/pagesFocus';
import { shownPages } from '../../read/pageView';
import { useBookWork } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { CropToken, TokenRingPicture } from './CropToken';
import { LooseText } from './LooseText';
import { plainText } from './fieldValues';
import type { TokenList as Listed } from './viewerState';
import { SCROLL_AREA } from '../../kit/scrollArea';

/** A token row's height (80 px token + 8 px padding top and bottom) and the gap between rows (`_scan-art.scss`). */
const ROW_HEIGHT = 96;
const ROW_GAP = 4;
const INITIAL_RECT = { width: 260, height: 600 };
const observeTokenScroller = observeScrollerRect(INITIAL_RECT);

interface TokenRowProps {
  readonly token: DraftToken;
  readonly inView: boolean;
  readonly top: number;
  readonly onShow: (page: number) => void;
  readonly onRename: (id: string, name: string) => void;
  readonly onRemove: (id: string) => void;
}

/**
 * What can be done with a token's figure, under its name, and that none was found: each in a place of its own, whether it
 * applies or not.
 */
function TokenFigure({ token, owner }: { readonly token: DraftToken; readonly owner: CutOwner }): React.JSX.Element {
  const none = useFigureOutcome(token.crop) === 'none';
  return (
    <>
      <span className="asi-token-row__told">{none ? t('cut.none') : ''}</span>
      <span className="asi-token-row__figure">
        <BackgroundButton owner={owner} crop={token.crop} className="asi-token-row__act" />
        <TouchUpButton owner={owner} crop={token.crop} className="asi-token-row__act" />
      </span>
    </>
  );
}

/** A token's picture and its name, which is typed where it stands, over what can be done with its figure, whose outline shows on its page while the row is pointed at; and its removal. Off the pages in view, its picture leads to its page. */
const TokenRow = React.memo(function TokenRow({ token, inView, top, onShow, onRename, onRemove }: TokenRowProps): React.JSX.Element {
  const remove = t('book.token.remove');
  const show = t('book.token.show', { page: token.crop.page + 1 });
  const art = <CropToken token={token} label={token.name} />;
  // The name is kept with every key, so Escape puts back the one the field had when the typing began.
  const before = useRef(token.name);
  const rename = (name: string): void => onRename(token.id, name);
  const { stage } = useBookView();
  const { figures } = useBookSession();
  const arriving = useCutStage((state) => state.arriving.includes(token.id));
  const owner = useMemo((): CutOwner => ({ kind: 'token', id: token.id }), [token.id]);
  useEffect(() => () => point(stage, owner, false), [stage, owner]);
  return (
    <div
      className="asi-token-row"
      data-token={token.id}
      data-arriving={arriving || undefined}
      style={{ transform: `translateY(${top}px)` }}
      onPointerEnter={() => point(stage, owner, true)}
      onPointerLeave={() => point(stage, owner, false)}
    >
      {/* One element whether its page is in view or not: a picture put in a new place is drawn anew and fades in. */}
      <LabelTooltip label={show} shown={!inView}>
        <button type="button" className="asi-token-row__show" aria-label={show} disabled={inView} onClick={() => onShow(token.crop.page)}>{art}</button>
      </LabelTooltip>
      <LooseText
        bare
        value={token.name}
        parse={plainText}
        label={t('book.token.name')}
        placeholder={t('book.token.unnamed')}
        className="asi-token-row__name"
        onChange={(name) => rename(typeof name === 'string' ? name : '')}
        onFocus={() => {
          before.current = token.name;
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          // Escape here gives the typing up; it closes no book.
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') rename(before.current);
          focusPages(event.currentTarget);
        }}
      />
      {figures && <TokenFigure token={token} owner={owner} />}
      <LabelTooltip label={remove}>
        <Button type="button" variant="ghost" size="icon" className="asi-book-field__icon asi-token-row__remove" aria-label={remove} onClick={() => onRemove(token.id)}><X aria-hidden /></Button>
      </LabelTooltip>
    </div>
  );
});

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
            <p className="asi-muted asi-book-strip__empty">{t(empty)}</p>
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
