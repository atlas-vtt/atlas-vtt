import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useStore } from 'zustand';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import type { StatblockName } from '../../read/bookSearch';
import { cropVisible, isCropActive, type CropInsets } from '../../read/pageCrop';
import { shapesOf } from '../../read/pageHighlightShapes';
import type { PageTone } from '../../read/readerTypes';
import { MIN_SEARCH_CHARS, parseSearchQuery } from '../../read/searchQuery';
import { matchThumbPages } from '../../read/thumbSearch';
import type { BitmapCache } from '../../worker/bitmapCache';
import { BitmapCanvas } from '../common/BitmapCanvas';
import { observeScrollerRect, type ScrollerRect } from '../common/observeScrollerRect';
import { Skeleton } from '../kit/Skeleton';
import { useBookSession, usePageCount } from '../panel/PanelContext';
import type { FindMark } from './BookFind';
import { useFoundMarks } from './find/useFoundMarks';
import { MarkLayer, MarkShapes } from './MarkShapes';
import { MatchedText } from './MatchedText';
import { thumbCache, thumbHeight, thumbScale } from './pageThumbs';
import { usePageNumbers } from './PageNumbersContext';
import { usePages } from './PagesContext';
import { shownPages } from './pageView';
import type { PagePlace } from './ReaderContext';
import { useBookCrop } from './useBookCrop';
import { useBookSearch } from './useBookSearch';
import { cachedPageArtRects } from './usePageArtRects';
import { useCurrentInView } from './useCurrentInView';
import { useRenderRevision } from './useScanRender';
import { ThumbScheduler } from './thumbScheduler';
import { THUMB_RESIZE_WAIT_MS, useThumbnail } from './useThumbnail';

/** The room around a thumbnail on its plate (`$surface-inset` in `_side-pages.scss`). */
const PLATE_INSET = 4;
/** Between two plates, as between the rows of the other side lists (`$side-row-gap` in `_reader.scss`). */
const ROW_GAP = 4;
/** The list's size before it is measured, and in jsdom. */
const INITIAL_RECT: ScrollerRect = { width: 232, height: 600 };
const observeList = observeScrollerRect(INITIAL_RECT);
const NO_STATBLOCKS: readonly StatblockName[] = [];

interface ThumbRowProps {
  readonly page: number;
  readonly label: string;
  readonly words: readonly string[];
  readonly rects?: readonly Rect[];
  /** The page is in view in the reader: alone, or either page of its spread. */
  readonly current: boolean;
  readonly cache: BitmapCache | null;
  readonly scheduler: ThumbScheduler | null;
  readonly scale: number;
  readonly tone: PageTone;
  readonly crop: CropInsets;
  readonly top: number;
  readonly height: number;
  readonly onGo: (page: number) => void;
}

/** Where the whole page lies in a thumbnail of what the crop leaves of it: larger than the box, moved by the cut margins. */
function croppedCanvas(crop: CropInsets): React.CSSProperties | undefined {
  if (!isCropActive(crop)) return undefined;
  const visible = cropVisible(crop);
  return { width: `${100 / visible.width}%`, height: `${100 / visible.height}%`, left: `${(-crop.left / visible.width) * 100}%`, top: `${(-crop.top / visible.height) * 100}%` };
}

const ThumbRow = React.memo(function ThumbRow({ page, label, words, rects, current, cache, scheduler, scale, tone, crop, top, height, onGo }: ThumbRowProps): React.JSX.Element {
  const job = useBookSession();
  const bitmap = useThumbnail(cache, page, scale, { scheduler, top, height, document: job.document });
  const size = useMemo(() => job.document.pageSize(page), [job.document, page]);
  // Only art boxes the reader found already: asking the worker for every thumbnail's would come before the pages' renders.
  const artRects = tone === 'dark' ? cachedPageArtRects(job.document, page) : undefined;
  const placed = useMemo(() => croppedCanvas(crop), [crop]);
  const shapes = useMemo(() => (rects && rects.length > 0 ? shapesOf(rects) : null), [rects]);
  return (
    <li className="asi-reader-side__thumb-item" data-page={page} style={{ transform: `translateY(${top}px)`, height }}>
      <button
        type="button"
        className="asi-reader-side__row asi-reader-side__thumb"
        aria-label={t('book.pageLabel', { page: label })}
        aria-current={current ? 'true' : undefined}
        data-match={words.length > 0 ? '' : undefined}
        onClick={() => onGo(page)}
      >
        <span className="asi-reader-side__thumb-page" data-drawn={bitmap ? '' : undefined} data-tone={tone}>
          {bitmap ? (
            <span className="asi-reader-side__thumb-canvas" style={placed}>
              <BitmapCanvas bitmap={bitmap} tone={tone} pageSize={size} {...(artRects && { artRects })} />
              {shapes && (
                <MarkLayer page={size} className="asi-reader-side__thumb-marks">
                  <MarkShapes shapes={shapes} className="asi-reader-found" />
                </MarkLayer>
              )}
            </span>
          ) : <Skeleton className="asi-reader-side__thumb-skeleton" live />}
          <span className="asi-reader-side__thumb-number" aria-hidden="true"><MatchedText text={label} words={words} /></span>
        </span>
      </button>
    </li>
  );
});

/**
 * The book's pages as thumbnails, one under another as wide as the list, each its page's own shape with the margins the
 * reader cuts off left out, and its number as the reader shows it. Virtualized, so only the rows in view and a few
 * beside them are mounted, and only those are drawn, small and after the pages' own renders. The pages in view are
 * marked and brought into view as the pages turn; a search (`query`/`words`) filters to pages matching by number or text.
 */
export const SidePages = React.memo(function SidePages({ query, words, scroller, go, onMark, onUnmount }: { query: string; words: readonly string[]; scroller: RefObject<HTMLDivElement | null>; go: (place: PagePlace) => void; onMark?: (mark: FindMark | null) => void; onUnmount?: () => void }): React.JSX.Element {
  const job = useBookSession();
  const numbers = usePageNumbers();
  const pageCount = usePageCount();
  const { viewer } = usePages();
  const search = useBookSearch(query, NO_STATBLOCKS);
  const textSearched = parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS;
  const found = useFoundMarks(onMark, { query: textSearched ? query : '', alike: search.alike, alikeOf: search.query });
  const { light, clear } = found;
  const unmountRef = useRef(onUnmount);
  unmountRef.current = onUnmount;
  useEffect(() => () => unmountRef.current?.(), []);
  const tone = useStore(job.reader.store, (record) => record.tone ?? 'paper');
  const crop = useBookCrop(job);
  // Drawn again, from a cache of its own, once the PDF's layers change what a page shows.
  useRenderRevision(job.document);
  const cache = thumbCache(job.document);
  useEffect(() => job.document.retainThumbnails?.(), [job.document]);
  const [room, setRoom] = useState({ width: INITIAL_RECT.width, density: 1, measured: false });
  const { width: listWidth, density, measured } = room;
  const known = useRef(room);
  const observeElementRect = useCallback((instance: Parameters<typeof observeList>[0], cb: (rect: ScrollerRect) => void) => observeList(instance, (rect) => {
    cb(rect);
    const ratio = instance.scrollElement?.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    // Only a new width or density draws the rows anew, not every height a resized panel passes through.
    if (known.current.measured && known.current.width === rect.width && known.current.density === ratio) return;
    known.current = { width: rect.width, density: ratio, measured: true };
    setRoom(known.current);
  }), []);
  const width = Math.max(1, listWidth - 2 * PLATE_INSET);
  const labels = useMemo(() => Array.from({ length: pageCount }, (_, page) => numbers.label(page)), [pageCount, numbers]);
  const { pages, matches } = useMemo(
    () => matchThumbPages(labels, words, query, { page: search.page, contents: search.contents, headings: search.headings, textPages: search.textPages }),
    [labels, words, query, search.page, search.contents, search.headings, search.textPages],
  );
  const heights = useMemo(() => pages.map((page) => thumbHeight(job.document.pageSize(page), crop, width) + 2 * PLATE_INSET), [pages, job.document, crop, width]);
  const shown = shownPages(viewer, pageCount);
  const pagesKey = shown.join(',');
  const currentRow = useMemo(() => pages.findIndex((page) => pagesKey.split(',').includes(String(page))), [pages, pagesKey]);
  const pickState = useRef({ matches, query, textSearched, alike: search.alike });
  pickState.current = { matches, query, textSearched, alike: search.alike };
  const onGo = useCallback((page: number): void => {
    const current = pickState.current;
    const match = current.matches.get(page);
    go(match ? { page: match.place.page, top: match.place.top } : { page, top: null });
    if (current.textSearched) light(current.query, match?.markHit ?? null, current.alike);
  }, [go, light]);
  // The list's scroller is its parent's, so the virtualizer takes it up a commit late and scrolls it to this offset
  // then: the list opens on the pages in view, or a search's top. `useCurrentInView` follows them from there; a stand of
  // its own at the opening as well came before the virtualizer's, which then scrolled the list a second time.
  const opening = (): number => {
    if (words.length > 0) return 0;
    const above = heights.slice(0, Math.max(0, currentRow)).reduce((sum, height) => sum + height + ROW_GAP, 0);
    return Math.max(0, above - (INITIAL_RECT.height - (heights[currentRow] ?? 0)) / 2);
  };
  const rows = useVirtualizer({
    count: pages.length,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => heights[index] ?? width,
    gap: ROW_GAP,
    overscan: 2,
    initialRect: INITIAL_RECT,
    initialOffset: opening,
    observeElementRect,
    getItemKey: (index) => String(pages[index] ?? index),
  });
  // Synchronously re-measure virtual rows before paint so widening/narrowing the sidebar never overlaps thumbnails.
  useLayoutEffect(() => rows.measure(), [rows, heights]);
  // What a search finds is read from its top; the list opens where `opening` puts it. Editing the query clears any
  // timed mark from an earlier pick so the new query lights live on the reader pages again.
  const searched = useRef(query);
  useEffect(() => {
    if (searched.current === query) return;
    searched.current = query;
    clear();
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [scroller, query, clear]);
  useCurrentInView(scroller, rows, currentRow >= 0 ? String(pages[currentRow]) : null, pagesKey, true);
  const virtualItems = rows.getVirtualItems();
  const schedulerState = useRef({ pages, width, density, crop, document: job.document, mountedRange: null as { readonly min: number; readonly max: number } | null });
  const mountedRange = virtualItems.length > 0 ? { min: virtualItems[0]!.index, max: virtualItems[virtualItems.length - 1]!.index } : null;
  schedulerState.current = { pages, width, density, crop, document: job.document, mountedRange };
  const scheduler = useMemo(() => (cache ? new ThumbScheduler({
    cache,
    fallbackHeight: INITIAL_RECT.height,
    getPages: () => schedulerState.current.pages,
    getScale: (page) => {
      const s = schedulerState.current;
      return thumbScale(s.document.pageSize(page).width, s.crop, s.width, s.density);
    },
    getConcurrency: () => schedulerState.current.document.thumbnailConcurrency?.() ?? 2,
    getMountedRange: () => schedulerState.current.mountedRange,
  }) : null), [cache]);
  useEffect(() => {
    if (!scheduler) return undefined;
    scheduler.attach(scroller.current);
    return () => scheduler.dispose();
  }, [scheduler, scroller]);
  const prevLayout = useRef<{ initialized: boolean; scheduler: ThumbScheduler | null; width: number; density: number; crop: CropInsets }>({
    initialized: false,
    scheduler: null,
    width,
    density,
    crop,
  });
  useEffect(() => {
    if (!scheduler) return;
    const prev = prevLayout.current;
    if (!measured) {
      prevLayout.current = { initialized: false, scheduler, width, density, crop };
      scheduler.refresh();
      return;
    }
    const resized = prev.initialized && prev.scheduler === scheduler
      && (prev.width !== width || prev.density !== density || prev.crop !== crop);
    prevLayout.current = { initialized: true, scheduler, width, density, crop };
    if (resized) scheduler.notifyResize(THUMB_RESIZE_WAIT_MS);
    else scheduler.refresh();
  }, [scheduler, pages, width, density, crop, measured]);
  if (pages.length === 0) {
    if (search.status === 'indexing') return <p className="asi-book-marks__empty">{t('book.find.indexing', { percent: Math.round(search.index.share * 100) })}</p>;
    if (search.status === 'searching') return <p className="asi-book-marks__empty" aria-hidden="true" />;
    if (search.status === 'scanned') return <p className="asi-book-marks__empty">{t('book.find.scanned')}</p>;
    if (search.status === 'restricted') return <p className="asi-book-marks__empty">{t('book.find.restricted')}</p>;
    return <p className="asi-book-marks__empty">{t('reader.side.search.none')}</p>;
  }
  return (
    <ul className="asi-reader-side__tree asi-reader-side__tree--virtual asi-reader-side__thumbs" style={{ height: rows.getTotalSize() }}>
      {virtualItems.map((row) => {
        const page = pages[row.index];
        if (page === undefined) return null;
        const rects = matches.get(page)?.rects;
        return (
          <ThumbRow
            key={row.key}
            page={page}
            label={labels[page] ?? String(page + 1)}
            words={words}
            {...(rects && rects.length > 0 && { rects })}
            current={shown.includes(page)}
            cache={cache}
            scheduler={scheduler}
            scale={thumbScale(job.document.pageSize(page).width, crop, width, density)}
            tone={tone}
            crop={crop}
            top={row.start}
            height={row.size}
            onGo={onGo}
          />
        );
      })}
    </ul>
  );
});
