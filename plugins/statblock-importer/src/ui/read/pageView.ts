import { viewCount, viewOf, viewPages, type Paging } from '../../read/spreads';
import { clampZoom, MIN_ZOOM } from './spreadZoom';

/** Where a book's pages stand, the same in both of its tabs: the page in view, shown in its spread or alone, and the zoom. Pure. */

export interface PageView extends Paging {
  /** The page in view, zero-based: the page shown alone, or one of the spread shown. */
  readonly page: number;
  /** A factor of the size that fits the pages into their room; it stays from one view to the next. */
  readonly zoom: number;
  /** How the page in view was come to: turned to page by page, or opened at it and jumped to. */
  readonly moved: 'step' | 'jump';
}

export type PageViewAction =
  /** The view of `page`, with `page` in view; `show` names the statblock to show there. */
  | { readonly type: 'goto'; readonly page: number; readonly pageCount: number; readonly show?: string }
  /** By `step` pages alone, or spreads. */
  | { readonly type: 'step'; readonly step: number; readonly pageCount: number }
  /** Pages alone or in spreads, and how the spreads pair them; the page in view stays in view. */
  | ({ readonly type: 'layout' } & Paging)
  | { readonly type: 'zoom'; readonly zoom: number };

/** The pages in view. */
export function shownPages(view: Pick<PageView, 'page' | keyof Paging>, pageCount: number): readonly number[] {
  return viewPages(viewOf(view.page, view), pageCount, view);
}

function clamp(value: number, count: number): number {
  return Math.min(Math.max(0, count - 1), Math.max(0, value));
}

/** `view` after `action`, keeping whatever else it holds; `view` itself where nothing changed. */
export function pageViewReducer<V extends PageView>(view: V, action: PageViewAction): V {
  switch (action.type) {
    case 'goto': {
      const page = clamp(action.page, action.pageCount);
      return page === view.page ? view : { ...view, page, moved: 'jump' };
    }
    case 'step': {
      const current = viewOf(view.page, view);
      const next = clamp(current + action.step, viewCount(action.pageCount, view));
      const page = next === current ? view.page : (viewPages(next, action.pageCount, view)[0] ?? view.page);
      return page === view.page ? view : { ...view, page, moved: 'step' };
    }
    case 'layout':
      if (action.layout === view.layout && action.firstPagePaired === view.firstPagePaired) return view;
      // The fit changes with the layout: the zoom goes back to it, so the page stays in view.
      return { ...view, layout: action.layout, firstPagePaired: action.firstPagePaired, zoom: action.layout === view.layout ? view.zoom : MIN_ZOOM };
    case 'zoom': {
      const zoom = clampZoom(action.zoom);
      return zoom === view.zoom ? view : { ...view, zoom };
    }
  }
}
