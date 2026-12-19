import React, { createContext, useContext } from 'react';
import type { ReaderTool, ToolId } from './readerTools';

/** A tool the book offers, and whether the book can take it yet. */
export interface OfferedTool {
  readonly tool: ReaderTool;
  readonly ready: boolean;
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

/** A tool on the reader's pages, as the reader shows it: drawn beside the side panel, which is open or not (`side`). */
export interface PagesTool {
  readonly tool: ReaderTool;
  readonly render: (side: boolean) => React.ReactNode;
}
