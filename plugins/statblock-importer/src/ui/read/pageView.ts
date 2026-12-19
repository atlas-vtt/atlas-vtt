import { viewCount, viewOf, viewPages, type PageLayout } from '../../read/spreads';
import { clampZoom, MIN_ZOOM } from './spreadZoom';

/** Where a book's pages stand, the same in both of its tabs: the page in view, shown in its spread or alone, and the zoom. Pure. */

export interface PageView {
  /** The page in view, zero-based: the page shown alone, or one of the spread shown. */
  readonly page: number;
  readonly layout: PageLayout;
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
  /** Pages alone or in spreads; the page in view stays in view. */
  | { readonly type: 'layout'; readonly layout: PageLayout }
  | { readonly type: 'zoom'; readonly zoom: number };

/** The pages in view. */
export function shownPages(view: Pick<PageView, 'page' | 'layout'>, pageCount: number): readonly number[] {
  return viewPages(viewOf(view.page, view.layout), pageCount, view.layout);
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
      const current = viewOf(view.page, view.layout);
      const next = clamp(current + action.step, viewCount(action.pageCount, view.layout));
      const page = next === current ? view.page : (viewPages(next, action.pageCount, view.layout)[0] ?? view.page);
      return page === view.page ? view : { ...view, page, moved: 'step' };
    }
    case 'layout':
      // The fit changes with the layout: the zoom goes back to it, so the page stays in view.
      return action.layout === view.layout ? view : { ...view, layout: action.layout, zoom: MIN_ZOOM };
    case 'zoom': {
      const zoom = clampZoom(action.zoom);
      return zoom === view.zoom ? view : { ...view, zoom };
    }
  }
}
