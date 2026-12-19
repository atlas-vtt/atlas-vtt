import type { ToolId } from '../tools/readerTools';

/**
 * What a view of a book leaves for the next view of it, in a panel or in a window of its own: its zoom and whether its
 * side panel was open, kept while the importer runs, and the tool that was on, kept only for a view that takes the
 * book's place as the book moves between a panel and a window. Its parts write it as it changes.
 */
export interface KeptView {
  zoom: number | null;
  side: boolean | null;
  tool: ToolId | null;
}

export const freshView = (): KeptView => ({ zoom: null, side: null, tool: null });
