import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { usePageCount } from '../../panel/PanelContext';
import { useBookView, useDraft } from './BookContext';
import type { Paging } from '../../../read/spreads';
import { shownPages, type PageView } from '../../read/pageView';
import type { ViewerState } from './viewerState';

export interface StatblocksInView {
  /** The statblocks of the pages in view, in the order of the book. */
  readonly statblocks: readonly DraftStatblock[];
  /** The one the strip shows: the one the viewer names while a part of it is in view, else the first that starts there, else the first that goes on there; while a part of one is looked for on other pages, or the strip keeps one (`pinned`), that one. */
  readonly shown: DraftStatblock | null;
}

export function statblocksInView(all: readonly DraftStatblock[], viewer: Pick<PageView, 'page' | keyof Paging> & Pick<ViewerState, 'shown' | 'tool' | 'pinned'>, pageCount: number): StatblocksInView {
  const pages = new Set(shownPages(viewer, pageCount));
  const starts = (statblock: DraftStatblock): boolean => pages.has(statblock.page);
  const statblocks = all.filter((statblock) => starts(statblock) || statblock.furtherParts?.some((part) => pages.has(part.page))
    // The one shown stays while the user looks at a place it may go on at.
    || (statblock.id === viewer.shown && statblock.offers?.some((offer) => pages.has(offer.page))));
  const growing = viewer.tool.kind === 'box' ? viewer.tool.partOf : null;
  const held = growing ?? (viewer.pinned ? viewer.shown : null);
  const whole = held === null ? undefined : all.find((statblock) => statblock.id === held);
  return { statblocks, shown: whole ?? statblocks.find((statblock) => statblock.id === viewer.shown) ?? statblocks.find(starts) ?? statblocks[0] ?? null };
}

export function useStatblocksInView(): StatblocksInView {
  const { viewer } = useBookView();
  return statblocksInView(useDraft().statblocks, viewer, usePageCount());
}
