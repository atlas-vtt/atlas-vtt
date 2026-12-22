import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { usePageCount } from '../../panel/PanelContext';
import { useBookView, useDraft } from './BookContext';
import type { Paging } from '../../../read/spreads';
import { shownPages, type PageView } from '../../read/pageView';

export interface StatblocksInView {
  /** The statblocks of the pages in view, in the order of the book. */
  readonly statblocks: readonly DraftStatblock[];
  /** The one the strip shows: the one last hovered while it is in view, else the first. */
  readonly shown: DraftStatblock | null;
}

export function statblocksInView(all: readonly DraftStatblock[], viewer: Pick<PageView, 'page' | keyof Paging> & { readonly shown: string | null }, pageCount: number): StatblocksInView {
  const pages = new Set(shownPages(viewer, pageCount));
  const statblocks = all.filter((statblock) => pages.has(statblock.page));
  return { statblocks, shown: statblocks.find((statblock) => statblock.id === viewer.shown) ?? statblocks[0] ?? null };
}

export function useStatblocksInView(): StatblocksInView {
  const { viewer } = useBookView();
  return statblocksInView(useDraft().statblocks, viewer, usePageCount());
}
