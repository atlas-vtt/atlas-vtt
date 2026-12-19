import { CircleUser, Monitor, ScrollText, type LucideIcon } from 'lucide-react';
import type { Atlas } from '../../atlas/atlas';
import type { MessageKey } from '../../i18n';

/**
 * The tools of a book's reader, one table: reading is what a book opens in, and a tool is turned on and off over it, one
 * at a time. A tool works on the reader's pages (`pages`), the pointer on a page its own and its list where the side
 * panel stands, or in a view of its own over the whole of the book (`whole`). A new tool is a row here and its view
 * (`toolViews`).
 */

export type ToolId = 'tokens' | 'statblocks' | 'show';

export type ToolPlace = 'pages' | 'whole';

/** The side panel's switch while a tool's list stands in it. */
export interface ToolSide {
  readonly show: MessageKey;
  readonly hide: MessageKey;
}

export interface ReaderTool {
  readonly id: ToolId;
  readonly label: MessageKey;
  /** As Atlas draws the kind of asset the tool makes. */
  readonly icon: LucideIcon;
  readonly place: ToolPlace;
  /** Offered only where the book's statblocks are extracted. */
  readonly extracting: boolean;
  /** Where the tool lists what it made, beside the pages. */
  readonly side: ToolSide | null;
  /**
   * Where a tool works on the book's draft: its name until the book has one, which a book whose statblocks are
   * extracted has once they are read, and a book that makes tokens alone as soon as the tool comes on.
   */
  readonly untilDrafted: MessageKey | null;
  /** The part of Atlas it works through, without which it is not offered. */
  readonly needs: keyof Atlas | null;
}

export const READER_TOOLS: readonly ReaderTool[] = [
  { id: 'tokens', label: 'reader.tool.tokens', icon: CircleUser, place: 'pages', extracting: false, side: { show: 'reader.side.tokensShow', hide: 'reader.side.tokensHide' }, untilDrafted: 'reader.tool.tokensUnread', needs: null },
  { id: 'statblocks', label: 'reader.tool.statblocks', icon: ScrollText, place: 'whole', extracting: true, side: null, untilDrafted: null, needs: null },
  { id: 'show', label: 'reader.tool.show', icon: Monitor, place: 'pages', extracting: false, side: null, untilDrafted: null, needs: 'playerView' },
];

/**
 * The tools a book offers: all where its statblocks are extracted, else those that need no extraction, and of those
 * only the ones whose part of Atlas the Atlas there now has.
 */
export function offeredTools(extracts: boolean, atlas: Atlas | null): readonly ReaderTool[] {
  return READER_TOOLS.filter((tool) => (extracts || !tool.extracting) && (tool.needs === null || (atlas?.[tool.needs] ?? null) !== null));
}

/** Whether the book can take `tool` now. */
export function toolReady(tool: ReaderTool, extracts: boolean, drafted: boolean): boolean {
  return tool.untilDrafted === null || !extracts || drafted;
}

export function toolOf(id: ToolId): ReaderTool {
  const tool = READER_TOOLS.find((each) => each.id === id);
  if (!tool) throw new Error(`No reader tool ${id}.`);
  return tool;
}
