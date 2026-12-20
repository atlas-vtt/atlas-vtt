import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { TurnSlot } from '../../read/pageTurn';
import { viewOf, viewPages, viewSlots } from '../../read/spreads';
import type { PageBitmap } from '../../worker/protocol';
import { useBookSession, usePageCount } from '../panel/PanelContext';
import { usePages } from './PagesContext';
import { largestPage, SPINE } from './spreadShape';
import { pageRenderScale } from './spreadZoom';
import { pageMarks } from './leafMarks';
import { usePageTurn } from './usePageTurn';
import { usePreload, useSettled } from './useScanRender';
import { useSpreadZoom } from './useSpreadZoom';
import { useWheelTurns } from './useWheelTurns';

/** A change of the room by fewer pixels keeps the pages as they are until the room has settled. */
const ROOM_STEP = 8;
/** How long the spread's size stays before its pages are rendered again at it. */
const SETTLE_MS = 200;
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
  /** Delay before requesting an uncached render while scrubbing rapidly through pages. */
  readonly deferRenderMs?: number;
  /** Last live page image drawn in this slot, kept visible until the new page renders so rapid turns never flash dark. */
  readonly slotFallback?: RefObject<PageBitmap | null>;
  /** A press on the page itself while nothing is drawn: the spread may pan. */
  readonly onEmptyPress: (event: React.PointerEvent<HTMLElement>) => void;
}

interface Room {
  readonly width: number;
  readonly height: number;
}

/** A room as measured last, and the window it was measured in: a book moved into a window of its own has another room. */
interface KnownRoom extends Room {
  readonly in: Document;
}

/** Last non-zero spread viewport per document and tab, so switching tabs mounts at full size without a synchronous forced layout. */
const rememberedRooms = new WeakMap<object, Map<string, KnownRoom>>();

function readRememberedRoom(document: object, key: string): KnownRoom | null {
  return rememberedRooms.get(document)?.get(key) ?? null;
}

function writeRememberedRoom(document: object, key: string, room: KnownRoom): void {
  if (room.width <= 0 || room.height <= 0) return;
  let byKey = rememberedRooms.get(document);
  if (!byKey) {
    byKey = new Map();
    rememberedRooms.set(document, byKey);
  }
  byKey.set(key, room);
}

function scaledSize(size: Room, scale: number): Room {
  return { width: size.width * scale, height: size.height * scale };
}

/**
 * The room the spread has, followed as the tab is resized: in steps while it changes, and to the pixel once it has
 * settled, so pages that fill a panel of their shape (book only) fill it to the edge.
 */
function useRoom(element: React.RefObject<HTMLDivElement | null>, document: object, roomKey: string): Room {
  const [room, setRoom] = useState<Room>(() => readRememberedRoom(document, roomKey) ?? { width: 0, height: 0 });
  useLayoutEffect(() => {
    const target = element.current;
    const win = target?.ownerDocument.defaultView;
    if (!target || !win) return undefined;
    const hasObserver = typeof win.ResizeObserver === 'function';
    const known = readRememberedRoom(document, roomKey);
    if (!known || known.in !== target.ownerDocument || !hasObserver) {
      const measured = { width: target.clientWidth, height: target.clientHeight, in: target.ownerDocument };
      writeRememberedRoom(document, roomKey, measured);
      setRoom((previous) => (previous.width === measured.width && previous.height === measured.height ? previous : measured));
    }
    if (!hasObserver) return undefined;
    let settled = 0;
    const observer = new win.ResizeObserver((entries) => {
      const next = entries[0]?.contentRect;
      if (!next) return;
      const exact = { width: next.width, height: next.height, in: target.ownerDocument };
      writeRememberedRoom(document, roomKey, exact);
      setRoom((previous) => (Math.abs(previous.width - exact.width) > ROOM_STEP || Math.abs(previous.height - exact.height) > ROOM_STEP ? exact : previous));
      win.clearTimeout(settled);
      settled = win.setTimeout(() => setRoom((previous) => (previous.width === exact.width && previous.height === exact.height ? previous : exact)), SETTLE_MS);
    });
    observer.observe(target);
    return () => {
      win.clearTimeout(settled);
      observer.disconnect();
    };
  }, [element, document, roomKey]);
  return room;
}

/**
 * The open spread, or the one page: page slots of one size, the size of the book's largest page at
 * one scale for the whole book, so nothing moves from one view to the next. In a spread the first
 * page stands on the right, as in a book. It zooms within its view and keeps its zoom from view to
 * view; its pages are rendered again at the zoom once it settles, and the views beside it are
 * rendered ahead at the size that fits. A turn page by page turns a leaf over and sounds as paper
 * (`usePageTurn`). Each tab draws its pages (`renderPage`) with what it shows over them. A new
 * `focusKey` takes the focus to the spread, where the arrow keys and Space turn the pages.
 */
export function SpreadView({
  renderPage,
  focusKey = null,
  roomKey = 'default',
}: {
  renderPage: (slot: PageSlot) => React.ReactNode;
  focusKey?: string | null;
  roomKey?: string;
}): React.JSX.Element {
  const job = useBookSession();
  const { viewer, dispatch } = usePages();
  const pageCount = usePageCount();
  const area = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const turning = useRef<HTMLDivElement>(null);
  const heldDocument = useRef<object>(job.document);
  const slotFallbacks = useRef<Record<'single' | 'left' | 'right', { current: PageBitmap | null }>>({
    single: { current: null },
    left: { current: null },
    right: { current: null },
  });
  const scrubRef = useRef<{ busy: boolean; lastAt: number; controller: AbortController | null }>({ busy: false, lastAt: 0, controller: null });
  const [, setScrubTick] = useState(0);
  if (heldDocument.current !== job.document) {
    heldDocument.current = job.document;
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
  const room = useRoom(area, job.document, roomKey);
  const largest = useMemo((): Room => largestPage(job.document, pageCount), [job, pageCount]);
  const spread = viewer.layout === 'spread';
  const across = spread ? 2 : 1;
  const spine = spread ? SPINE : 0;
  const fit = room.width > 0 && largest.width > 0 ? Math.min((room.width - spine) / (across * largest.width), room.height / largest.height) : 0;
  const cssScale = fit * viewer.zoom;
  const ratio = area.current?.win.devicePixelRatio ?? 1;
  const ahead = pageRenderScale(fit, ratio, largest);
  const view = viewOf(viewer.page, viewer.layout);
  const slots = viewSlots(view, pageCount, viewer.layout);
  const placed: { readonly page: number | null; readonly side: 'single' | 'left' | 'right' }[] = slots.map((page, index) => ({
    page,
    side: !spread ? 'single' : index === 0 ? 'left' : 'right',
  }));
  for (const slot of placed) {
    if (slot.page === null) slotFallbacks.current[slot.side].current = null;
  }
  // The page turned to comes first, so it is rendered before the other page of the spread; the stylesheet keeps each slot on its side.
  const ordered = placed[1]?.page === viewer.page ? [...placed].reverse() : placed;
  const wantedSharp = pageRenderScale(cssScale, ratio, largest);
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
    const targetScale = pageRenderScale(fit * goalZoom, ratio, largest);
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
      if (bitmap && !controller.signal.aborted && heldDocument.current === doc) slotFallbacks.current[side].current = bitmap;
    })).finally(() => {
      if (scrubRef.current.controller === controller) {
        scrubRef.current.busy = false;
        scrubRef.current.controller = null;
      }
      if (!controller.signal.aborted && heldDocument.current === doc) setScrubTick((tick) => tick + 1);
    });
  }, [fast, ahead, view, job.document]);
  usePageTurn(turning, {
    view: { book: job.document, pageCount, layout: viewer.layout, view, zoom: viewer.zoom, moved: viewer.moved },
    geometry: cssScale > 0 ? { slotWidth: largest.width * cssScale, slotHeight: largest.height * cssScale, spine: spine * viewer.zoom, pageSize: (page) => scaledSize(job.document.pageSize(page), cssScale) } : null,
    bitmapOf: (page) => job.document.cachedPageImage(page, null, ahead),
    marksOf: (page) => pageMarks(job.reader.store.getState(), page, job.document.pageSize(page), viewer.layout),
  });
  const nextPages = viewPages(view + direction, pageCount, viewer.layout);
  const prevPages = viewPages(view - direction, pageCount, viewer.layout);
  usePreload([...nextPages, ...prevPages], ahead, fast ? PRELOAD_DELAY_MS : 0);
  usePreload(sharp > ahead ? nextPages : [], sharp > ahead ? sharp : 0, ZOOM_PRELOAD_DELAY_MS);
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
                  <React.Fragment key={page}>
                    {renderPage({ page, side, ...scaledSize(job.document.pageSize(page), cssScale), scale: sharp, base: ahead, deferRenderMs, slotFallback: slotFallbacks.current[side], onEmptyPress: pan.start })}
                  </React.Fragment>
                )}
              </div>
            ))}
            <div ref={turning} className="asi-page-turn" aria-hidden />
          </div>
        </div>
      )}
    </div>
  );
}
