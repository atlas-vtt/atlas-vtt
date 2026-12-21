import type React from 'react';
import { useEffect, useMemo, useReducer } from 'react';
import type { BookSession } from '../../book/BookSession';
import { extractsIn } from '../../plugin/extracts';
import type { StatblockName } from '../../read/bookSearch';
import type { PageLayout } from '../../read/spreads';
import { statblockNames } from '../../scanJob/scanJobTypes';
import { useExtractionStateOr } from '../scan/useExtraction';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../scan/book/viewerState';
import type { Pages } from '../read/PagesContext';
import type { ViewChoices } from './viewChoices';

const NO_STATBLOCKS: readonly never[] = [];

/** A view's pages of a book, with their reducer, as the pages' context hands them on. */
export interface BookPages {
  readonly viewer: ViewerState;
  readonly dispatch: React.Dispatch<ViewerAction>;
  readonly pages: Pages;
}

/**
 * The pages of a book in one view of it, at `layout` and, where given, `zoom`: they open on the page the book was left on
 * in any view, and each page turned to is where the book is left now. A book that makes tokens alone rests on drawing them.
 */
export function useBookPages(job: BookSession, layout: PageLayout, zoom: number | null = null, view: Pick<ViewChoices, 'keepsBook'> = { keepsBook: true }, start: number | null = null): BookPages {
  const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => {
    const initial = initialViewer(start ?? job.reader.store.getState().page, layout);
    const zoomed = zoom === null ? initial : viewerReducer(initial, { type: 'zoom', zoom });
    return extractsIn(job) ? zoomed : viewerReducer(zoomed, { type: 'mode', mode: 'tokens' });
  });
  useEffect(() => dispatch({ type: 'layout', layout }), [layout]);
  // Only the book's view keeps its place in the book; a further view keeps its own while it is shown.
  const keeps = view.keepsBook;
  useEffect(() => {
    if (keeps) job.reader.edit({ type: 'view', page: viewer.page });
  }, [job, viewer.page, keeps]);
  const pages = useMemo(() => ({ viewer, dispatch }), [viewer]);
  return { viewer, dispatch, pages };
}

/** The book's statblocks by name, for its search; `null` in a session that extracts none. */
export function useStatblockNames(job: BookSession): readonly StatblockName[] | null {
  const found = useExtractionStateOr((state) => state.draft?.statblocks ?? NO_STATBLOCKS, NO_STATBLOCKS);
  const names = useMemo(() => statblockNames(found), [found]);
  return extractsIn(job) ? names : null;
}
