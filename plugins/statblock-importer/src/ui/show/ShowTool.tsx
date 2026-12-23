import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import { viewOf, viewSlots } from '../../read/spreads';
import { showNotice } from '../notice/notices';
import { useAtlas, useBookName, useBookSession, usePageCount, usePanel } from '../panel/PanelContext';
import { shownPages } from '../read/pageView';
import { largestPage } from '../read/spreadShape';
import { useBookCrop } from '../read/useBookCrop';
import { useToolHosts } from '../tools/toolHosts';
import type { ToolProps } from '../tools/toolViews';
import { AreaLayer } from './AreaLayer';
import { handoutName, showCapture } from './handout';
import { ShowButton } from './ShowLayer';
import { NO_AREA, showReducer, type ShowAction } from './showState';
import { resolveCapture, singlePageSpace, splitSpreadRect, spreadPictures, spreadSlotSpace, type ResolvedCapture, type SpreadPicture, type SpreadSpace } from './spreadCapture';
import { useHandoutShown } from './useHandout';
import { usePagePictures } from './usePagePictures';

interface ShownMark {
  readonly surfaceKey: number;
  readonly rect: Rect;
}

/**
 * Showing a piece of a page (or a two-page spread stitched across the spine) to the players, a tool of the reader:
 * an embedded picture is shown by one press on it, or a box drawn across one or two pages, moved and resized, and
 * shown once its button is pressed; either is drawn from the PDF and handed to Atlas's player view.
 */
export function ShowTool({ viewer }: ToolProps): React.JSX.Element | null {
  const session = useBookSession();
  const book = useBookName();
  const playerView = useAtlas()?.playerView ?? null;
  const { keys } = usePanel();
  const pageCount = usePageCount();
  const hosts = useToolHosts();
  const crop = useBookCrop(session);
  const [state, dispatch] = useReducer(showReducer, NO_AREA);
  const showing = useRef(false);
  // The area last shown from here, marked while players are shown a handout.
  const [last, setLast] = useState<ShownMark | null>(null);
  const handout = useHandoutShown();
  useEffect(() => {
    if (!handout) setLast(null);
  }, [handout]);

  const view = viewOf(viewer.page, viewer.layout);
  const slots = viewSlots(view, pageCount, viewer.layout);
  const pages = shownPages(viewer, pageCount);
  const slot0 = slots[0] ?? null;
  const slot1 = slots.length === 2 ? (slots[1] ?? null) : null;
  const isTwoPageSpread = hosts.spreadLayer !== null && slot0 !== null && slot1 !== null;
  const surfaceKey = isTwoPageSpread ? -(slot0 + 1) : (pages[0] ?? 0);
  const targetHost = isTwoPageSpread ? hosts.spreadLayer : (pages[0] !== undefined ? hosts.pages.get(pages[0]) ?? null : null);
  const inView = `${viewer.layout}:${pages.join(',')}`;
  const inViewRef = useRef(inView);
  inViewRef.current = inView;

  const space = useMemo((): SpreadSpace | null => {
    if (isTwoPageSpread && slot0 !== null && slot1 !== null) {
      const slotSize = largestPage(session.document, pageCount, crop);
      return spreadSlotSpace([slot0, slot1], (page) => session.document.pageSize(page), slotSize, crop);
    }
    const page = pages[0];
    return page !== undefined ? singlePageSpace(page, session.document.pageSize(page)) : null;
  }, [isTwoPageSpread, slot0, slot1, pages, session.document, pageCount, crop]);

  const picturesByPage = usePagePictures(session.document, pages);
  const pictures = useMemo(() => (space ? spreadPictures(space, picturesByPage) : []), [space, picturesByPage]);

  useEffect(() => dispatch({ type: 'turned' }), [inView, isTwoPageSpread]);
  const open = state.kind === 'drawing' || state.kind === 'boxed';
  useEffect(() => (open ? keys.useEscape(() => {
    dispatch({ type: 'drop' });
    return true;
  }) : undefined), [keys, open]);

  const acceptRect = useCallback((rect: Rect): boolean => (
    space !== null && splitSpreadRect(space, rect).length > 0
  ), [space]);

  const send = useCallback((capture: ResolvedCapture, mark: ShownMark, start: ShowAction): void => {
    if (showing.current || !playerView || capture.slices.length === 0) return;
    const startedView = inViewRef.current;
    showing.current = true;
    dispatch(start);
    showCapture(session.document, playerView, capture, handoutName(book, capture.pages)).then((shown) => {
      dispatch({ type: shown || inViewRef.current !== startedView ? 'shown' : 'failed' });
      if (shown) setLast(mark);
    }, (error: unknown) => {
      console.error('[Atlas Books] A piece of a page could not be shown to the players', error);
      showNotice(t('reader.show.failed'));
      dispatch({ type: inViewRef.current === startedView ? 'failed' : 'shown' });
    }).finally(() => {
      showing.current = false;
    });
  }, [playerView, session, book]);

  const show = useCallback((): void => {
    if (!space || state.kind !== 'boxed' || state.held) return;
    const resolved = resolveCapture(space, state.rect, state.source, (page) => session.document.pageSize(page));
    send(resolved, { surfaceKey, rect: state.rect }, { type: 'show' });
  }, [space, state, session.document, surfaceKey, send]);

  const showPicture = useCallback((picture: SpreadPicture): void => {
    if (state.kind !== 'none') return;
    const source = { page: picture.page, rect: picture.sourceRect, draws: picture.draws };
    const pageSize = session.document.pageSize(picture.page);
    send(
      {
        slices: [{ page: picture.page, pageSize, rect: picture.sourceRect, draws: picture.draws }],
        totalWidth: picture.sourceRect[2] - picture.sourceRect[0],
        totalHeight: picture.sourceRect[3] - picture.sourceRect[1],
        pages: [picture.page],
      },
      { surfaceKey, rect: picture.rect },
      { type: 'showPicture', page: surfaceKey, rect: picture.rect, source },
    );
  }, [state.kind, session.document, surfaceKey, send]);

  if (!space || !targetHost) return null;
  const shown = handout ? last : null;
  return createPortal(
    <AreaLayer
      surfaceKey={surfaceKey}
      size={space.size}
      state={state}
      dispatch={dispatch}
      pictures={pictures}
      onPickPicture={showPicture}
      acceptRect={acceptRect}
      shownRect={shown?.surfaceKey === surfaceKey ? shown.rect : null}
    >
      <ShowButton busy={state.kind === 'showing'} onShow={show} />
    </AreaLayer>,
    targetHost,
    isTwoPageSpread ? `spread-${surfaceKey}` : `page-${surfaceKey}`,
  );
}
