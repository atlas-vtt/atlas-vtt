import type React from 'react';
import { useEffect } from 'react';
import { usePanel } from '../panel/PanelContext';
import { ExtractView } from '../scan/ExtractView';
import type { ViewerAction, ViewerState } from '../scan/book/viewerState';
import { MapTool } from '../maps/MapTool';
import { ShowTool } from '../show/ShowTool';
import { TokenTool } from '../tokens/TokenTool';
import { BUILD_EXTRACTS } from '../../plugin/extracts';
import type { ToolId } from './readerTools';
import type { EndPanel } from './ToolsContext';

/** What a tool's view is handed: the pages the reader shares with it, and the reader's panel at the right. */
export interface ToolProps {
  readonly viewer: ViewerState;
  readonly dispatch: React.Dispatch<ViewerAction>;
  readonly end: EndPanel;
}

/** A tool's view over the whole book has no panel of the reader's beside it. */
export const NO_END: EndPanel = { compact: false, open: false, setOpen: () => undefined };

/** Extracting statblocks: its view over the whole of the book, shown over the whole of Atlas's view each time it comes on. */
function StatblockTool({ viewer, dispatch }: ToolProps): React.JSX.Element {
  const { showFull } = usePanel();
  useEffect(() => showFull(), [showFull]);
  return <ExtractView viewer={viewer} dispatch={dispatch} />;
}

/** Each tool's view (`readerTools`). */
export const TOOL_VIEWS: Readonly<Record<ToolId, (props: ToolProps) => React.JSX.Element | null>> = {
  tokens: TokenTool,
  statblocks: BUILD_EXTRACTS ? StatblockTool : () => null,
  show: ShowTool,
  maps: MapTool,
};
