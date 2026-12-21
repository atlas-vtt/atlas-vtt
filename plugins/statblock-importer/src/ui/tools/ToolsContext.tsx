import React, { createContext, useContext } from 'react';
import type { MessageKey } from '../../i18n';
import type { ReaderTool, ToolId } from './readerTools';

/** A tool the book offers, and whether the book can take it yet. */
export interface OfferedTool {
  readonly tool: ReaderTool;
  readonly ready: boolean;
  /** Why the tool cannot be turned on here, where it is not for want of the book's statblocks (`untilDrafted`). */
  readonly why?: MessageKey;
}

/** The book's tools as its panel holds them: the one on, those offered, and the switch of each. */
export interface Tools {
  readonly active: ToolId | null;
  readonly offered: readonly OfferedTool[];
  /** Turns the tool on, or off where it is on. */
  readonly toggle: (id: ToolId) => void;
}

const ToolsContext = createContext<Tools | null>(null);

export function ToolsProvider({ value, children }: { value: Tools; children: React.ReactNode }): React.JSX.Element {
  return <ToolsContext.Provider value={value}>{children}</ToolsContext.Provider>;
}

/** The book's tools; `null` where the reader is shown for reading alone. */
export function useTools(): Tools | null {
  return useContext(ToolsContext);
}

/**
 * The reader's panel at the right, which a tool on the pages may stand its list in: beside the pages in a wide reader,
 * a sheet over them in a compact one (`compact`), open there only on asking (`open`), never with the left one.
 */
export interface EndPanel {
  readonly compact: boolean;
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
}

/** A tool on the reader's pages, as the reader shows it, with the reader's panel at the right. */
export interface PagesTool {
  readonly tool: ReaderTool;
  readonly render: (end: EndPanel) => React.ReactNode;
}
