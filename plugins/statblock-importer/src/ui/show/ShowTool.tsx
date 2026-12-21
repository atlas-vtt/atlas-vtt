import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../../i18n';
import { useAtlas, useBookName, useBookSession, usePageCount, usePanel } from '../panel/PanelContext';
import { shownPages } from '../read/pageView';
import { useToolHosts } from '../tools/toolHosts';
import type { ToolProps } from '../tools/toolViews';
import type { PagePicture } from '../../read/pagePictures';
import { handoutName, showArea, type PageArea } from './handout';
import { NO_AREA, showReducer, type ShowAction } from './showState';
import { ShowLayer } from './ShowLayer';
import { ShowWorkProvider, type ShowWork } from './showWork';
import { showNotice } from '../notice/notices';
import { useHandoutShown } from './useHandout';
import { usePagePictures } from './usePagePictures';

/**
 * Showing a piece of a page to the players, a tool of the reader: a picture of the page shown by one press on it, or a
 * box drawn on a page, moved and resized, and shown once its button is pressed; either is drawn from the PDF and handed
 * to Atlas's player view as any picture shown there is. The box goes as the pages turn; Escape lets go of it before it
 * leaves the tool. Atlas tells how the showing went; the tool says only that Atlas could not take the picture.
 */
export function ShowTool({ viewer }: ToolProps): React.JSX.Element {
  const session = useBookSession();
  const book = useBookName();
  const playerView = useAtlas()?.playerView ?? null;
  const { keys } = usePanel();
  const pageCount = usePageCount();
  const hosts = useToolHosts();
  const [state, dispatch] = useReducer(showReducer, NO_AREA);
  const showing = useRef(false);
  // The area last shown from here, marked while players are shown a handout; the mark cannot tell one shown since from
  // elsewhere in Atlas, so it goes only with the handout itself or the next one shown from here.
  const [last, setLast] = useState<PageArea | null>(null);
  const handout = useHandoutShown();
  useEffect(() => {
    if (!handout) setLast(null);
  }, [handout]);
  const inView = shownPages(viewer, pageCount).join(',');
  const inViewRef = useRef(inView);
  inViewRef.current = inView;

  useEffect(() => dispatch({ type: 'turned' }), [inView]);
  const open = state.kind === 'drawing' || state.kind === 'boxed';
  useEffect(() => (open ? keys.useEscape(() => {
    dispatch({ type: 'drop' });
    return true;
  }) : undefined), [keys, open]);

  // A box confirmed or a picture pressed: drawn from the PDF and shown in place of any handout shown, the tool kept on
  // for the next. Shown to nobody (Atlas says why), the area stays as a box, to be shown once the players are there.
  const send = useCallback((area: PageArea, start: ShowAction): void => {
    if (showing.current || !playerView) return;
    const startedView = inViewRef.current;
    showing.current = true;
    dispatch(start);
    showArea(session.document, playerView, area, handoutName(book, area.page)).then((shown) => {
      dispatch({ type: shown || inViewRef.current !== startedView ? 'shown' : 'failed' });
      if (shown) setLast(area);
    }, (error: unknown) => {
      console.error('[Atlas Books] A piece of a page could not be shown to the players', error);
      showNotice(t('reader.show.failed'));
      dispatch({ type: inViewRef.current === startedView ? 'failed' : 'shown' });
    }).finally(() => {
      showing.current = false;
    });
  }, [playerView, session, book]);
  const show = useCallback((): void => {
    if (state.kind === 'boxed' && !state.held) {
      send({ page: state.page, rect: state.rect, ...(state.source?.draws && { draws: state.source.draws }) }, { type: 'show' });
    }
  }, [state, send]);
  const showPicture = useCallback((page: number, picture: PagePicture): void => {
    if (state.kind === 'none') {
      send(
        { page, rect: picture.rect, draws: picture.draws },
        { type: 'showPicture', page, rect: picture.rect, source: { page, rect: picture.rect, draws: picture.draws } },
      );
    }
  }, [state, send]);
  const pictures = usePagePictures(session.document, [...hosts.pages.keys()]);

  const shown = handout ? last : null;
  const work = useMemo((): ShowWork => ({ state, dispatch, show, pictures, showPicture, shown }), [state, show, pictures, showPicture, shown]);
  return (
    <ShowWorkProvider value={work}>
      {[...hosts.pages].map(([page, host]) => createPortal(<ShowLayer page={page} />, host, `page-${page}`))}
    </ShowWorkProvider>
  );
}
