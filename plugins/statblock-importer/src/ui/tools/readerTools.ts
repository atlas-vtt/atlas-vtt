import { CircleUser, Map as MapIcon, Monitor, ScrollText, type LucideIcon } from 'lucide-react';
import type { Atlas } from '../../atlas/atlas';
import type { MessageKey } from '../../i18n';

/**
 * The tools of a book's reader, one table: reading is what a book opens in, and a tool is turned on and off over it, one
 * at a time. A tool works on the reader's pages (`pages`), the pointer on a page its own and its list, where it has one
 * (`endPanel`), in the reader's panel at the right, or in a view of its own over the whole of the book (`whole`). A new
 * tool is a row here and its view (`toolViews`).
 */

export type ToolId = 'tokens' | 'statblocks' | 'show' | 'maps';

export type ToolPlace = 'pages' | 'whole';

export interface ReaderTool {
  readonly id: ToolId;
  readonly label: MessageKey;
  /** As Atlas draws the kind of asset the tool makes. */
  readonly icon: LucideIcon;
  readonly place: ToolPlace;
  /** It shows a panel of its own at the right of the pages, which take their room from it as from the side panel. */
  readonly endPanel: boolean;
  /** Offered only where the book's statblocks are extracted. */
  readonly extracting: boolean;
  /**
   * Where a tool works on the book's draft: its name until the book has one, which a book whose statblocks are
   * extracted has once they are read, and a book that makes tokens alone as soon as the tool comes on.
   */
  readonly untilDrafted: MessageKey | null;
  /** The part of Atlas it works through, without which it is not offered. */
  readonly needs: keyof Atlas | null;
}

export const READER_TOOLS: readonly ReaderTool[] = [
  { id: 'tokens', label: 'reader.tool.tokens', icon: CircleUser, place: 'pages', endPanel: true, extracting: false, untilDrafted: 'reader.tool.tokensUnread', needs: null },
  { id: 'statblocks', label: 'reader.tool.statblocks', icon: ScrollText, place: 'whole', endPanel: false, extracting: true, untilDrafted: null, needs: null },
  { id: 'maps', label: 'reader.tool.maps', icon: MapIcon, place: 'pages', endPanel: false, extracting: false, untilDrafted: null, needs: 'libraryMaps' },
  { id: 'show', label: 'reader.tool.show', icon: Monitor, place: 'pages', endPanel: false, extracting: false, untilDrafted: null, needs: 'playerView' },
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
