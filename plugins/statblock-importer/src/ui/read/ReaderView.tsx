import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { unionAll } from '../../geometry/rect';
import type { ContentsView } from '../../read/contentsViews';
import type { PlaceInbox } from '../../read/placeInbox';
import { pageHeightOf, pageRectOf, sameRect } from '../../read/readerGeometry';
import type { StatblockName } from '../../read/bookSearch';
import type { BookPlace } from '../../read/readerTypes';
import type { PageViewAction } from './pageView';
import { useActiveFindMark } from './find/useFoundMarks';
import { PagesProvider, usePages } from './PagesContext';
import { PageNumbersProvider } from './PageNumbersContext';
import { bookNumbers } from './bookNumbers';
import { useWayBack } from './useWayBack';
import { SpreadView } from './SpreadView';
import { shownPages } from './pageView';
import { useBookSession, usePageCount, usePanel } from '../panel/PanelContext';
import { TooltipProvider } from '../common/primitives';
import { bookLink } from './bookLinks';
import { ReaderBar } from './ReaderBar';
import { ReaderProvider, type ContentsPick, type PagePlace, type Reader } from './ReaderContext';
import { focusReducer, IDLE } from './readerFocus';
import { ReaderPage } from './ReaderPage';
import type { NamingBookmark } from './BookmarkButtons';
import { NO_QUERIES, ReaderSide, type SideQueries } from './ReaderSide';
import type { SideList } from './SideSearch';
import { ToolHostsProvider, useReaderHosts } from '../tools/toolHosts';
import { useBookCrop } from './useBookCrop';
import { useFocusKept } from './useFocusKept';
import { useSideWidth } from './useSideWidth';
import type { EndPanel, PagesTool } from '../tools/ToolsContext';

const NO_NAMES: readonly StatblockName[] = [];

/** How long the place a link names stays lit. */
const FLASH_MS = 1600;
/** Points of the page left above a place scrolled to. */
const ABOVE = 24;
/** A highlight is the one a link names when its box lies this close to the link's. */
const SAME_PLACE = 2;

/** Consecutive page turns closer than this count as rapid paging. */
const FAST_PAGE_MS = 350;
/** Elements inside the reader that jump to a place: middle-clicking one opens its target in another view. */
const JUMP_TARGET = '.asi-reader-link:not(.asi-reader-dice), button.asi-reader-side__row, button.asi-book-marks__go, .asi-book-find__hit';

/** Scrolls the zoomed spread so `top` (page points) of `page` stands near its top (or only when out of view where `ifHidden`); whether the page was there. */
function scrollToPlace(root: HTMLElement | null, page: number, top: number, pageHeight: number, ifHidden = false): boolean {
  const element = root?.querySelector(`[data-reader-page="${page}"]`);
  const surface = element?.querySelector('.asi-reader-page__surface') ?? element;
  const area = element?.closest('.asi-book-spread');
  if (!surface || !area || pageHeight <= 0) return false;
  const box = surface.getBoundingClientRect();
  const view = area.getBoundingClientRect();
  const y = box.top + (top / pageHeight) * box.height;
  const inY = y >= view.top && y <= view.bottom - Math.min((ABOVE / pageHeight) * box.height, view.height / 4);
  const insetX = Math.min(40, view.width / 4);
  const inX = box.right > view.left + insetX && box.left < view.right - insetX;
  if (ifHidden && inY && inX) return true;
  if (!ifHidden || !inY) {
    const offset = box.top - view.top + area.scrollTop;
    area.scrollTop = Math.max(0, offset + ((top - ABOVE) / pageHeight) * box.height);
  }
  if (ifHidden && !inX) area.scrollLeft = Math.max(0, box.left - view.left + area.scrollLeft);
  return true;
}

/**
 * The reader: its bar, the side panel with the contents, bookmarks and highlights, and the spread with the pages'
 * text to select, their links, highlights and search marks. A link followed into the book (`inbox`) turns to its
 * page and height and lights its place, or shows the highlight it names. In a compact panel the side panel lies over
 * the pages as a sheet, so it starts closed, closes as the panel becomes compact, and closes again once it took the
 * reader to a place (not in Zen mode, `zen`, where it stays while the pointer is on it) or a press lands beside it,
 * which reaches nothing of the pages under it. A floating panel's bar
 * offers book only while no tool is on. A tool on the pages (`tool`) draws over them and stands its list in the
 * reader's panel at the right, beside the pages or, compact, as a sheet over them from the right that never stands
 * with the left one; the side panel stays as it was, and what was selected or open on the pages closes. A view of its own size elsewhere (`roomKey`)
 * remembers its own room.
 */
export function ReaderView({ inbox, compact, floating, zen = false, statblocks, tool = null, roomKey = 'read' }: { inbox: PlaceInbox; compact: boolean; floating: boolean; zen?: boolean; statblocks: readonly StatblockName[] | null; tool?: PagesTool | null; roomKey?: string }): React.JSX.Element {
  const job = useBookSession();
  const crop = useBookCrop(job);
  const tone = useStore(job.reader.store, (record) => record.tone ?? 'paper');
  const { app, keys, kept, settings, view } = usePanel();
  const { viewer, dispatch: turn } = usePages();
  const pageCount = usePageCount();
  const root = useRef<HTMLDivElement>(null);
  // Every jump made in the reader goes through the way back's dispatch, which keeps the place it was made from.
  const way = useWayBack(job, root, viewer, turn, pageCount, view?.number ?? 1);
  // A jump pressed with Ctrl or Cmd, or the middle button, opens in another view of the book; this view stays.
  const inOther = useRef(false);
  const middleClick = useRef(false);
  const elsewhere = useCallback((page: number, top: number | null): boolean => {
    if (!inOther.current || !view) return false;
    inOther.current = false;
    return view.openView({ page: Math.min(Math.max(0, page), pageCount - 1), top });
  }, [view, pageCount]);
  const dispatch = useCallback((action: PageViewAction): void => {
    if (action.type === 'goto' && elsewhere(action.page, null)) return;
    way.dispatch(action);
  }, [elsewhere, way]);
  const pages = useMemo(() => ({ viewer, dispatch }), [viewer, dispatch]);
  const numbering = bookNumbers(job, pageCount);
  const numbers = useSyncExternalStore(numbering.subscribe, numbering.getSnapshot);
  const [focus, dispatchFocus] = useReducer(focusReducer, IDLE);
  const { mark, setFindMark, setSideMark, clearSideStanding } = useActiveFindMark();
  const [side, setSideOpen] = useState(kept?.side ?? !compact);
  // Each side list's search, kept while the view lives: the side panel closing and opening again finds it as left.
  const [queries, setQueries] = useState<SideQueries>(NO_QUERIES);
  const onQuery = useCallback((list: SideList, query: string): void => setQueries((before) => ({ ...before, [list]: query })), []);
  const [contentsView, setContentsViewState] = useState<ContentsView | null>(kept?.contentsView ?? null);
  const onContentsView = useCallback((next: ContentsView): void => { setContentsViewState(next); if (kept) kept.contentsView = next; }, [kept]);
  // The panel at the right, as a sheet: closed as a tool comes, so the pages are free to draw on.
  const [endOpen, setEndOpenState] = useState(false);
  const setSide = useCallback((open: boolean): void => {
    setSideOpen(open);
    if (kept) kept.side = open;
    if (open && compact) setEndOpenState(false);
  }, [compact, kept]);
  const closeSide = useCallback((): void => setSide(false), [setSide]);
  const setEndOpen = useCallback((open: boolean): void => {
    setEndOpenState(open);
    if (open && compact) setSideOpen(false);
  }, [compact]);
  const [naming, setNaming] = useState<NamingBookmark | null>(null);
  const [scroll, setScroll] = useState<{ readonly page: number; readonly top: number; readonly ifHidden?: boolean } | null>(null);
  const hosts = useReaderHosts();
  const spreadHost = useCallback((element: HTMLDivElement | null) => hosts.spread(element), [hosts]);
  const toolOn = tool !== null;
  const endPanel = tool?.tool.endPanel === true;
  const sideWidth = useSideWidth(root, compact || zen, endPanel && !compact, settings);
  const shown = shownPages(viewer, pageCount);
  const shownKey = shown.join(',');
  const shownKeyRef = useRef(shownKey);
  shownKeyRef.current = shownKey;
  const turnClock = useRef<{ key: string; at: number; fast: boolean }>({ key: shownKey, at: Number.NEGATIVE_INFINITY, fast: false });
  if (turnClock.current.key !== shownKey) {
    const now = performance.now();
    turnClock.current = { key: shownKey, at: now, fast: now - turnClock.current.at < FAST_PAGE_MS };
  }
  const pagingFast = turnClock.current.fast;
  // The entry of the contents pressed last, kept while the side panel closes and opens, forgotten once its page is left.
  const [pressed, setPressed] = useState<{ readonly key: string; readonly page: number } | null>(null);
  if (pressed && !shown.includes(pressed.page)) setPressed(null);
  const press = (key: string, page: number): void => { if (!inOther.current) setPressed({ key, page }); };
  const pressContents = useCallback(press, []);
  const contents = useMemo((): ContentsPick => ({ pressed: pressed?.key ?? null, press: pressContents }), [pressed, pressContents]);
  useFocusKept(root);

  useEffect(() => keys.use((step) => dispatch({ type: 'step', step, pageCount })), [keys, dispatch, pageCount]);
  useEffect(() => keys.useHistory((direction) => (direction < 0 ? way.back() : way.forward())), [keys, way]);
  useEffect(() => { if (compact) setSide(false); }, [compact, setSide]);
  // A tool coming or going finds the sheet at the right closed.
  useEffect(() => setEndOpen(false), [endPanel, setEndOpen]);
  // A sheet over the pages, a side panel is what Escape closes first; beside the pages it is no layer, and Escape
  // goes on to whatever holds the book.
  const sheet = compact && (side || (endPanel && endOpen));
  useEffect(() => (sheet ? keys.useEscape(() => {
    setSide(false);
    setEndOpen(false);
    return true;
  }) : undefined), [keys, sheet, setSide, setEndOpen]);
  const end = useMemo((): EndPanel => ({ compact, open: !compact || endOpen, setOpen: setEndOpen }), [compact, endOpen, setEndOpen]);
  // `shownKey` stands for the pages in view.
  useEffect(() => dispatchFocus({ type: 'shown', pages: shownKey.split(',').map(Number) }), [shownKey]);
  useEffect(() => (focus.kind === 'idle' ? undefined : keys.useEscape(() => {
    root.current?.ownerDocument.getSelection()?.removeAllRanges();
    dispatchFocus({ type: 'close' });
    return true;
  })), [keys, focus.kind]);
  useEffect(() => {
    if (!toolOn) return;
    root.current?.ownerDocument.getSelection()?.removeAllRanges();
    dispatchFocus({ type: 'close' });
  }, [toolOn]);
  useEffect(() => {
    if (focus.kind !== 'flash') return undefined;
    const timer = window.setTimeout(() => dispatchFocus({ type: 'settle' }), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [focus]);
  useEffect(() => {
    if (!scroll || !shownKey.split(',').includes(String(scroll.page))) return undefined;
    const frame = window.requestAnimationFrame(() => {
      if (scrollToPlace(root.current, scroll.page, scroll.top, job.document.pageSize(scroll.page).height, scroll.ifHidden)) setScroll(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [job, scroll, shownKey]);

  const go = useCallback((place: PagePlace): void => {
    if (elsewhere(place.page, place.top)) return;
    if (!place.ifHidden || !shownKeyRef.current.split(',').includes(String(place.page))) dispatch({ type: 'goto', page: place.page, pageCount });
    if (place.top !== null) setScroll({ page: place.page, top: place.top, ...(place.ifHidden ? { ifHidden: true } : {}) });
    if (place.focus) dispatchFocus(place.focus);
  }, [dispatch, pageCount, elsewhere]);

  const open = useCallback(async (place: BookPlace): Promise<void> => {
    const page = Math.min(Math.max(0, place.page), pageCount - 1);
    dispatch({ type: 'goto', page, pageCount });
    const [frame] = place.frame ?? [];
    if (frame) return go({ page, top: frame.rect[1], focus: { type: 'frame', page, parts: place.frame ?? [] } });
    const toPage = await job.reader.page(page).then((data) => data.toPage, () => null);
    const rect = place.rect && toPage ? pageRectOf(place.rect, toPage) : null;
    const top = place.pageTop ?? (rect ? rect[1] : place.top !== null && toPage ? pageHeightOf(0, place.top, toPage) : null);
    const match = rect ? job.reader.store.getState().highlights.find((each) => {
      const box = unionAll(each.rects);
      return each.page === page && box !== null && sameRect(box, rect, SAME_PLACE);
    }) : undefined;
    go({ page, top, ...(match ? { focus: { type: 'open', id: match.id, page } } : rect ? { focus: { type: 'flash', page, rects: [rect] } } : {}) });
  }, [job, dispatch, go, pageCount]);

  useEffect(() => {
    const take = (): void => {
      const place = inbox.take();
      if (place) void open(place);
    };
    take();
    return inbox.subscribe(take);
  }, [inbox, open]);

  const link = useCallback((subpath: string, page: number) => bookLink(app, job, subpath, page), [app, job]);
  const wayBack = useMemo(() => ({ back: way.back, backTo: way.backTo }), [way.back, way.backTo]);
  const value = useMemo((): Reader => ({ focus, dispatchFocus, mark, go, link, pagingFast, contents, way: wayBack }), [focus, mark, go, link, pagingFast, contents, wayBack]);
  // The mouse's back and forward buttons, as a browser's: the book's, not Obsidian's tab history, while over the book.
  const pressInOther = (event: React.MouseEvent): void => {
    if (middleClick.current) return;
    if ((event.target as Partial<Element>).closest?.('.asi-reader-dice')) { inOther.current = false; return; }
    inOther.current = Boolean(view?.canOpenView()) && (event.ctrlKey || event.metaKey);
  };
  // The middle button presses no jump by itself: on one, it presses it, in another view.
  const middle = (event: React.MouseEvent): void => {
    if (event.button !== 1) return;
    const target = (event.target as Partial<Element>).closest?.(JUMP_TARGET);
    if (!target || !('click' in target) || !view?.canOpenView()) return;
    event.preventDefault();
    inOther.current = true;
    middleClick.current = true;
    try {
      (target as HTMLElement).click();
    } finally {
      middleClick.current = false;
      inOther.current = false;
    }
  };
  const mouseWay = (event: React.MouseEvent): void => {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'mouseup') void (event.button === 3 ? way.back() : way.forward());
  };
  const mouseDown = (event: React.MouseEvent): void => {
    if (event.button === 1 && (event.target as Partial<Element>).closest?.(JUMP_TARGET)) { event.preventDefault(); return; }
    mouseWay(event);
  };
  return (
    <TooltipProvider delayDuration={300}>
      <ReaderProvider value={value}>
        <PagesProvider value={pages}>
          <PageNumbersProvider value={numbers}>
            <ToolHostsProvider value={hosts}>
              <div ref={root} className="asi-reader" data-side={side || undefined} data-end={(endPanel && !compact) || undefined} data-compact={compact || undefined} onMouseDown={mouseDown} onMouseUp={mouseWay} onClickCapture={pressInOther} onClick={() => { inOther.current = false; }} onAuxClick={middle}>
                <ReaderBar
                  statblocks={statblocks}
                  floating={floating}
                  toolOn={toolOn}
                  side={side}
                  onSide={() => setSide(!side)}
                  onMark={setFindMark}
                  onBookmarked={(page) => {
                    setNaming({ page, taken: () => setNaming(null) });
                    setSide(true);
                  }}
                />
                <div className="asi-reader__main">
                  {side && <ReaderSide statblocks={statblocks ?? NO_NAMES} queries={queries} onQuery={onQuery} contentsView={contentsView} onContentsView={onContentsView} sideWidth={sideWidth} naming={naming} onGo={go} onMark={setSideMark} onSideUnmount={clearSideStanding} link={link} {...(compact && !zen && { onWent: closeSide })} />}
                  {tool?.render(end)}
                  <div ref={spreadHost} className="asi-reader__spread">
                    <SpreadView roomKey={view && view.number > 1 ? `${roomKey}~${view.number}` : roomKey} crop={crop} tone={tone} renderPage={(slot) => <ReaderPage {...slot} />} />
                    {sheet && (
                      <div
                        className="asi-reader__scrim"
                        aria-hidden="true"
                        onPointerDown={(event) => {
                          event.preventDefault();
                          setSide(false);
                          setEndOpen(false);
                        }}
                      />
                    )}
                  </div>
                </div>
              </div>
            </ToolHostsProvider>
          </PageNumbersProvider>
        </PagesProvider>
      </ReaderProvider>
    </TooltipProvider>
  );
}
