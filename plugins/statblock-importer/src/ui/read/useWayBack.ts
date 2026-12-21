import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type RefObject } from 'react';
import type { BookSession } from '../../book/BookSession';
import { goneBack, goneForward, jumped, NO_HISTORY, type ReadingHistory, type ReadingPlace } from '../../read/readingHistory';
import type { PageView, PageViewAction } from './pageView';

/** A book's way back, kept for it while the plugin runs, whichever view of it is mounted: nothing of it is stored. */
class HistoryStore {
  private history: ReadingHistory = NO_HISTORY;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): ReadingHistory => this.history;

  set(history: ReadingHistory): void {
    if (history === this.history) return;
    this.history = history;
    for (const listener of this.listeners) listener();
  }
}

const stores = new WeakMap<BookSession, Map<number, HistoryStore>>();

function storeOf(job: BookSession, view: number): HistoryStore {
  let byView = stores.get(job);
  if (!byView) {
    byView = new Map();
    stores.set(job, byView);
  }
  let store = byView.get(view);
  if (!store) {
    store = new HistoryStore();
    byView.set(view, store);
  }
  return store;
}

/** Drops the way back kept for `view` of `job`, once a further view of the book closes. */
export function clearWayBack(job: BookSession, view: number): void {
  stores.get(job)?.delete(view);
}

/** The way back and forward, and the pages' dispatch that keeps the place of every jump made through it. */
export interface WayBack {
  readonly dispatch: Dispatch<PageViewAction>;
  /** Whether the way back or forward led anywhere. */
  readonly back: () => boolean;
  readonly forward: () => boolean;
  /** The page Back leads to; `null` where there is nowhere to go back to. */
  readonly backTo: number | null;
}

function spreadOf(root: HTMLElement | null): HTMLElement | null {
  return root?.querySelector<HTMLElement>('.asi-book-spread') ?? null;
}

/** The middle of what the zoomed spread shows, as a share of its whole; `null` where all of it is in view. */
function middleOf(spread: HTMLElement | null): ReadingPlace['middle'] {
  if (!spread || (spread.scrollWidth <= spread.clientWidth + 1 && spread.scrollHeight <= spread.clientHeight + 1)) return null;
  return { x: (spread.scrollLeft + spread.clientWidth / 2) / spread.scrollWidth, y: (spread.scrollTop + spread.clientHeight / 2) / spread.scrollHeight };
}

/**
 * The reader's way back: every jump made through `dispatch` (a link, the contents, a bookmark, a highlight, a search
 * result, the page field, a page reference, a link from a note) keeps where the reader was, zoomed in what of the pages
 * was in view; Back returns there, Forward goes on again. A page turned is no jump. The zoom and layout are the view's
 * own and no jump changes them.
 */
export function useWayBack(job: BookSession, root: RefObject<HTMLElement | null>, viewer: PageView, dispatch: Dispatch<PageViewAction>, pageCount: number, view = 1): WayBack {
  const store = storeOf(job, view);
  const history = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const page = useRef(viewer.page);
  page.current = viewer.page;
  const [restore, setRestore] = useState<{ readonly page: number; readonly middle: NonNullable<ReadingPlace['middle']> } | null>(null);
  const here = useCallback((): ReadingPlace => ({ page: page.current, middle: middleOf(spreadOf(root.current)) }), [root]);

  const recording = useCallback((action: PageViewAction): void => {
    if (action.type === 'goto') store.set(jumped(store.getSnapshot(), here(), Math.min(Math.max(0, action.page), action.pageCount - 1)));
    dispatch(action);
  }, [store, here, dispatch]);

  const travel = useCallback((way: typeof goneBack): boolean => {
    const gone = way(store.getSnapshot(), here());
    if (!gone) return false;
    store.set(gone.history);
    dispatch({ type: 'goto', page: gone.place.page, pageCount });
    setRestore(gone.place.middle ? { page: gone.place.page, middle: gone.place.middle } : null);
    return true;
  }, [store, here, dispatch, pageCount]);

  // The place gone back to is shown where it was once its pages are laid out.
  useEffect(() => {
    if (!restore || viewer.page !== restore.page) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const spread = spreadOf(root.current);
      if (spread) {
        spread.scrollLeft = restore.middle.x * spread.scrollWidth - spread.clientWidth / 2;
        spread.scrollTop = restore.middle.y * spread.scrollHeight - spread.clientHeight / 2;
      }
      setRestore(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [restore, viewer.page, root]);

  const back = useCallback(() => travel(goneBack), [travel]);
  const forward = useCallback(() => travel(goneForward), [travel]);
  const backTo = history.back.at(-1)?.page ?? null;
  return useMemo(() => ({ dispatch: recording, back, forward, backTo }), [recording, back, forward, backTo]);
}
