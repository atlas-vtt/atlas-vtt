import type { ContentsView } from '../../read/contentsViews';
import type { SideList } from '../read/SideSearch';
import type { ToolId } from '../tools/readerTools';

/**
 * What a view of a book leaves for the next view of it, in a panel or in a window of its own: its zoom, whether its
 * side panel was open, the list and contents view it showed, kept while the importer runs, and the tool that was on
 * and the page, kept only for a view that takes the book's place as the book moves between a panel and a window (the
 * page also for a view opened at a place). Its parts write it as it changes.
 */
export interface KeptView {
  zoom: number | null;
  side: boolean | null;
  list: SideList | null;
  contentsView: ContentsView | null;
  tool: ToolId | null;
  /** The page the view starts on: a new view opened at a place, or a view moving between a panel and a window. */
  page: number | null;
}

export const freshView = (): KeptView => ({ zoom: null, side: null, list: null, contentsView: null, tool: null, page: null });
