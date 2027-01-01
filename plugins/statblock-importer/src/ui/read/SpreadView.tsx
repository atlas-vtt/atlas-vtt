import React, { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { croppedPageSize, NO_CROP, type CropInsets } from '../../read/pageCrop';
import type { TurnSlot } from '../../read/pageTurn';
import type { PageTone } from '../../read/readerTypes';
import { viewOf, viewPages, viewSlots } from '../../read/spreads';
import { warmTonedBitmap } from '../common/drawTonedBitmap';
import { useBookSession, usePageCount } from '../panel/PanelContext';
import { useSpreadLayerHost, useSpreadMoverHost } from '../tools/toolHosts';
import { usePages } from './PagesContext';
import { largestPage, SPINE } from './spreadShape';
import { pageRenderScale } from './spreadZoom';
import { pageMarks } from './leafMarks';
import { cachedPageArtRects, hasCachedPageArtRects, warmPageArtRects } from './usePageArtRects';
import { usePageTurn } from './usePageTurn';
import { usePreload, useSettled, type RenderedPage } from './useScanRender';
import { useSpreadRoom, type Room } from './useSpreadRoom';
import { useSpreadZoom } from './useSpreadZoom';
import { useWheelTurns } from './useWheelTurns';

/** How long a committed zoom waits before asking for sharp renders when not already pre-warmed. */
const SHARP_SETTLE_MS = 60;
/** Wait this long after the last wheel zoom tick before pre-warming sharp renders in parallel with the glide. */
const GLIDE_WARM_MS = 90;
/** Steps closer than this come from a held arrow key scrubbing through pages. */
const FAST_STEP_MS = 180;
/** Delay before an uncached page asks the worker to render while scrubbing rapidly. */
const FAST_RENDER_DELAY_MS = 95;
/** Minimum gap between live preview renders during a held-key scrub so pages flip visibly without flooding the worker. */
const SCRUB_PREVIEW_MS = 180;
/** Delay before adjacent spreads preload, keeping the worker clear during rapid flipping. */
const PRELOAD_DELAY_MS = 140;
/** Delay before preloading the next spread at zoomed scale, after current sharp renders and zoom clicks settle. */
const ZOOM_PRELOAD_DELAY_MS = 380;
/** Idle delay before pre-toning adjacent dark-mode bitmaps so forward turns avoid a synchronous pixel inversion stall. */
const DARK_WARM_DELAY_MS = 260;

/** A page of the spread as its slot lays it out, for the tab to draw it with what it shows over it. */
export interface PageSlot {
  readonly page: number;
  readonly side?: TurnSlot;
  readonly width: number;
  readonly height: number;
  /** The render scale it is drawn at once it is rendered. */
  readonly scale: number;
  /** The render scale the spreads are rendered ahead at, shown until then. */
  readonly base: number;
  /** Active normalized margin crop for this page slot. */
  readonly crop?: CropInsets;
  /** Delay before requesting an uncached render while scrubbing rapidly through pages. */
  readonly deferRenderMs?: number;
  /** Last live page image drawn in this slot, kept visible until the new page renders so rapid turns never flash dark. */
  readonly slotFallback?: RefObject<RenderedPage | null>;
  /** A press on the page itself while nothing is drawn: the spread may pan. */
  readonly onEmptyPress: (event: React.PointerEvent<HTMLElement>) => void;
}

function scaledSize(size: Room, scale: number): Room {
  return { width: size.width * scale, height: size.height * scale };
}

/**
 * The open spread, or the one page: page slots of one size, the size of the book's largest page at
 * one scale for the whole book, so nothing moves from one view to the next. In a spread the first
 * page stands on the right, as in a book, or beside the second where the book asks (`spreads.ts`).
 * It zooms within its view and keeps its zoom from view to view; its pages are rendered again at the zoom once it settles, and the views beside it are
 * rendered ahead at the size that fits. A turn page by page turns a leaf over and sounds as paper
 * (`usePageTurn`). Each tab draws its pages (`renderPage`) with what it shows over them. A new
 * `focusKey` takes the focus to the spread, where the arrow keys and Space turn the pages.
 */
export function SpreadView({
  renderPage,
  focusKey = null,
  roomKey = 'default',
  crop = NO_CROP,
  tone = 'paper',
}: {
  renderPage: (slot: PageSlot) => React.ReactNode;
  focusKey?: string | null;
  roomKey?: string;
  crop?: CropInsets;
  tone?: PageTone;
}): React.JSX.Element {
  const job = useBookSession();
  const { viewer, dispatch } = usePages();
  const pageCount = usePageCount();
  const area = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const turning = useRef<HTMLDivElement>(null);
  const spreadLayerHost = useSpreadLayerHost();
  const heldDocument = useRef<object>(job.document);
  const docId = useRef(0);
  const slotFallbacks = useRef<Record<'single' | 'left' | 'right', { current: RenderedPage | null }>>({
    single: { current: null },
    left: { current: null },
    right: { current: null },
  });
  const scrubRef = useRef<{ busy: boolean; lastAt: number; controller: AbortController | null }>({ busy: false, lastAt: 0, controller: null });
  const [, setScrubTick] = useState(0);
  if (heldDocument.current !== job.document) {
    heldDocument.current = job.document;
    docId.current += 1;
    slotFallbacks.current.single.current = null;
    slotFallbacks.current.left.current = null;
    slotFallbacks.current.right.current = null;
    scrubRef.current.controller?.abort();
    scrubRef.current = { busy: false, lastAt: 0, controller: null };
  }
  useEffect(() => () => {
    scrubRef.current.controller?.abort();
    scrubRef.current = { busy: false, lastAt: 0, controller: null };
  }, []);
  const room = useSpreadRoom(area, job.document, roomKey);
  const rawLargest = useMemo((): Room => largestPage(job.document, pageCount), [job, pageCount]);
  const largest = useMemo((): Room => croppedPageSize(rawLargest, crop), [rawLargest, crop]);
  const spread = viewer.layout === 'spread';
  const across = spread ? 2 : 1;
  const spine = spread ? SPINE : 0;
  const fit = room.width > 0 && largest.width > 0 ? Math.min((room.width - spine) / (across * largest.width), room.height / largest.height) : 0;
  const cssScale = fit * viewer.zoom;
  const ratio = area.current?.win.devicePixelRatio ?? 1;
  const ahead = pageRenderScale(fit, ratio, rawLargest);
  const view = viewOf(viewer.page, viewer);
  const slots = viewSlots(view, pageCount, viewer);
  const placed: { readonly page: number | null; readonly side: 'single' | 'left' | 'right' }[] = slots.map((page, index) => ({
    page,
    side: !spread ? 'single' : index === 0 ? 'left' : 'right',
  }));
  for (const slot of placed) {
    if (slot.page === null) slotFallbacks.current[slot.side].current = null;
  }
  // The page turned to comes first, so it is rendered before the other page of the spread; the stylesheet keeps each slot on its side.
  const ordered = placed[1]?.page === viewer.page ? [...placed].reverse() : placed;
  const wantedSharp = pageRenderScale(cssScale, ratio, rawLargest);
  // Pre-warm sharp renders of the visible pages while a wheel zoom glides to its target, without triggering React state updates.
  const warmRef = useRef<{ timer: number | null; controller: AbortController | null; scale: number }>({ timer: null, controller: null, scale: 0 });
  const sharpWarm = wantedSharp > 0 && (warmRef.current.scale === wantedSharp || ordered.some(({ page }) => page !== null && job.document.cachedPageImage(page, null, wantedSharp) !== null));
  const sharp = useSettled(wantedSharp, sharpWarm ? 0 : SHARP_SETTLE_MS);
  const base = { width: across * largest.width * fit + spine, height: largest.height * fit };

  const warmZoom = (goalZoom: number | null): void => {
    if (warmRef.current.timer !== null) window.clearTimeout(warmRef.current.timer);
    warmRef.current.timer = null;
    if (goalZoom === null) {
      warmRef.current.scale = 0;
      warmRef.current.controller?.abort();
      warmRef.current.controller = null;
      return;
    }
    if (goalZoom === viewer.zoom) return;
    const targetScale = pageRenderScale(fit * goalZoom, ratio, rawLargest);
    if (targetScale <= 0) return;
    const pages = ordered.map(({ page }) => page).filter((page): page is number => page !== null);
    warmRef.current.timer = window.setTimeout(() => {
      warmRef.current.timer = null;
      warmRef.current.controller?.abort();
      const controller = new AbortController();
      warmRef.current.controller = controller;
      warmRef.current.scale = targetScale;
      for (const page of pages) job.document.pageImage(page, null, targetScale, controller.signal).catch(() => undefined);
    }, GLIDE_WARM_MS);
  };
  useEffect(() => () => {
    if (warmRef.current.timer !== null) window.clearTimeout(warmRef.current.timer);
    warmRef.current.controller?.abort();
  }, []);

  const pan = useSpreadZoom(area, layer, base, room, viewer.zoom, dispatch, warmZoom);
  useSpreadMoverHost(pan.mover);
  useWheelTurns(area, useCallback((step: number) => dispatch({ type: 'step', step, pageCount }), [dispatch, pageCount]));
  const travel = useRef<{ view: number; at: number; direction: 1 | -1; fast: boolean }>({ view, at: Number.NEGATIVE_INFINITY, direction: 1, fast: false });
  if (travel.current.view !== view) {
    const now = performance.now();
    const direction: 1 | -1 = view >= travel.current.view ? 1 : -1;
    const fast = viewer.moved === 'step' && now - travel.current.at < FAST_STEP_MS;
    travel.current = { view, at: now, direction, fast };
  }
  const { direction, fast } = travel.current;
  const deferRenderMs = fast ? FAST_RENDER_DELAY_MS : 0;
  // While holding an arrow key, render at most one uncached preview at a time at a steady cadence so the reader sees
  // live pages flipping past instead of freezing on the first page, without piling cancelled renders onto the worker.
  useEffect(() => {
    if (!fast || ahead <= 0) return;
    const scrub = scrubRef.current;
    const now = performance.now();
    if (scrub.busy || now - scrub.lastAt < SCRUB_PREVIEW_MS) return;
    const missing = placed.filter((slot): slot is { readonly page: number; readonly side: 'single' | 'left' | 'right' } => (
      slot.page !== null && job.document.cachedPageImage(slot.page, null, ahead) === null
    ));
    if (missing.length === 0) return;
    const doc = job.document;
    const controller = new AbortController();
    scrub.busy = true;
    scrub.lastAt = now;
    scrub.controller = controller;
    void Promise.all(missing.map(async ({ page, side }) => {
      const bitmap = await doc.pageImage(page, null, ahead, controller.signal).catch(() => null);
      if (bitmap && !controller.signal.aborted && heldDocument.current === doc) slotFallbacks.current[side].current = { bitmap, page };
    })).finally(() => {
      if (scrubRef.current.controller === controller) {
        scrubRef.current.busy = false;
        scrubRef.current.controller = null;
      }
      if (!controller.signal.aborted && heldDocument.current === doc) setScrubTick((tick) => tick + 1);
    });
  }, [fast, ahead, view, job.document]);
  usePageTurn(turning, {
    view: { book: job.document, pageCount, layout: viewer.layout, firstPagePaired: viewer.firstPagePaired, view, zoom: viewer.zoom, moved: viewer.moved },
    geometry: cssScale > 0 ? {
      slotWidth: largest.width * cssScale,
      slotHeight: largest.height * cssScale,
      spine: spine * viewer.zoom,
      pageSize: (page) => scaledSize(croppedPageSize(job.document.pageSize(page), crop), cssScale),
    } : null,
    bitmapOf: (page) => job.document.cachedPageImage(page, null, ahead),
    marksOf: (page) => pageMarks(job.reader.store.getState(), page, job.document.pageSize(page), viewer, crop),
    tone,
    crop,
    pageSizeOf: (page) => job.document.pageSize(page),
    artRectsOf: (page) => cachedPageArtRects(job.document, page),
  });
  const nextPages = viewPages(view + direction, pageCount, viewer);
  const prevPages = viewPages(view - direction, pageCount, viewer);
  const adjacentKey = [...nextPages, ...prevPages].join(',');
  const nextKey = nextPages.join(',');
  usePreload([...nextPages, ...prevPages], ahead, fast ? PRELOAD_DELAY_MS : 0);
  usePreload(sharp > ahead ? nextPages : [], sharp > ahead ? sharp : 0, ZOOM_PRELOAD_DELAY_MS);
  useEffect(() => {
    if (tone !== 'dark' || !adjacentKey) return undefined;
    const pages = adjacentKey.split(',').map(Number);
    if (!fast) {
      warmPageArtRects(job.document, pages);
      return undefined;
    }
    const timer = window.setTimeout(() => warmPageArtRects(job.document, pages), PRELOAD_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [tone, job.document, adjacentKey, fast]);
  useEffect(() => {
    if (tone !== 'dark' || fast || ahead <= 0 || !nextKey) return undefined;
    const pages = nextKey.split(',').map(Number);
    let cancelled = false;
    let index = 0;
    let timer: number | null = null;
    const step = (): void => {
      if (cancelled || index >= pages.length) return;
      const page = pages[index++]!;
      const bitmap = job.document.cachedPageImage(page, null, ahead);
      if (bitmap && (!job.document.imageDraws || hasCachedPageArtRects(job.document, page))) {
        warmTonedBitmap(bitmap, 'dark', job.document.pageSize(page), cachedPageArtRects(job.document, page));
      }
      if (!cancelled && index < pages.length) timer = window.setTimeout(step, 32);
    };
    timer = window.setTimeout(step, DARK_WARM_DELAY_MS);
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [tone, fast, ahead, nextKey, job.document]);
  useEffect(() => {
    if (focusKey !== null) area.current?.focus({ preventScroll: true });
  }, [focusKey]);
  return (
    <div
      ref={area}
      className="asi-book-spread"
      tabIndex={-1}
      data-pannable={viewer.zoom > 1 || undefined}
      data-panning={pan.panning || undefined}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) pan.start(event);
      }}
      {...pan.handlers}
    >
      {cssScale > 0 && (
        <div className="asi-book-spread__pages" style={{ width: base.width * viewer.zoom, height: base.height * viewer.zoom }}>
          <div ref={layer} className="asi-book-spread__layer" style={{ gap: spine * viewer.zoom }}>
            {ordered.map(({ page, side }) => (
              <div key={side} className="asi-book-slot" data-side={side} style={{ width: largest.width * cssScale, height: largest.height * cssScale }}>
                {page !== null && (
                  <React.Fragment key={docId.current}>
                    {renderPage({ page, side, ...scaledSize(croppedPageSize(job.document.pageSize(page), crop), cssScale), scale: sharp, base: ahead, crop, deferRenderMs, slotFallback: slotFallbacks.current[side], onEmptyPress: pan.start })}
                  </React.Fragment>
                )}
              </div>
            ))}
            <div ref={turning} className="asi-page-turn" aria-hidden />
            {spreadLayerHost && <div ref={spreadLayerHost} className="asi-reader-tool asi-reader-tool--spread" />}
          </div>
        </div>
      )}
    </div>
  );
}
