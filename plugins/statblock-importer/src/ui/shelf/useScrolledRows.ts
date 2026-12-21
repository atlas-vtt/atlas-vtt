import { useCallback, useLayoutEffect, useState } from 'react';
import { rowAt } from './libraryRows';

/** Rows mounted beyond those in view, above and below, in pixels. */
const OVERSCAN_PX = 360;

export interface RowWindow {
  readonly from: number;
  readonly to: number;
}

/** The nearest box around `element` that scrolls its content up and down; `null` for none. */
export function scrollerOf(element: HTMLElement): HTMLElement | null {
  const view = element.ownerDocument.defaultView;
  for (let at = element.parentElement; at && view; at = at.parentElement) {
    const { overflowY } = view.getComputedStyle(at);
    if (overflowY === 'auto' || overflowY === 'scroll') return at;
  }
  return null;
}

const sameWindow = (a: RowWindow, b: RowWindow): boolean => a.from === b.from && a.to === b.to;

/**
 * The rows of a list that lies in a scrolling box of someone else's, below content of theirs that may grow and shrink
 * (Atlas's Books tab, its books over the list): those in view and a stretch around them, found from where the list
 * stands in its scroller at each scroll, each change of size and each render. `starts` holds where each row begins
 * and, last, the list's height.
 */
export function useScrolledRows(list: HTMLElement | null, starts: readonly number[]): { readonly rows: RowWindow; readonly scroller: HTMLElement | null } {
  const [rows, setRows] = useState<RowWindow>({ from: 0, to: 0 });
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const count = starts.length - 1;

  const measure = useCallback((): void => {
    if (!list) return;
    const box = scroller ?? list.ownerDocument.documentElement;
    const viewTop = box.getBoundingClientRect().top - list.getBoundingClientRect().top;
    const viewBottom = viewTop + (scroller?.clientHeight ?? list.ownerDocument.defaultView?.innerHeight ?? 0);
    const next = { from: rowAt(starts, viewTop - OVERSCAN_PX), to: Math.min(count, rowAt(starts, viewBottom + OVERSCAN_PX) + 1) };
    setRows((before) => (sameWindow(before, next) ? before : next));
  }, [list, scroller, starts, count]);

  useLayoutEffect(() => {
    if (list) setScroller(scrollerOf(list));
  }, [list]);

  useLayoutEffect(() => {
    const view = list?.ownerDocument.defaultView;
    if (!list || !view) return undefined;
    const target = scroller ?? view;
    target.addEventListener('scroll', measure, { passive: true });
    const resized = 'ResizeObserver' in view ? new view.ResizeObserver(measure) : null;
    // Whatever stands over the list in its scroller moves it as it grows or shrinks.
    for (const element of [list, ...(scroller ? [scroller, ...scroller.children] : [])]) resized?.observe(element);
    return () => {
      target.removeEventListener('scroll', measure);
      resized?.disconnect();
    };
  }, [list, scroller, measure]);

  useLayoutEffect(measure, [measure]);
  return { rows, scroller };
}
