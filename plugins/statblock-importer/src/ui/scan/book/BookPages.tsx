import React, { useRef, useSyncExternalStore } from 'react';
import { usePanel } from '../../panel/PanelContext';
import { SpreadView } from '../../read/SpreadView';
import { PageView } from './PageView';
import { StatusLine } from './StatusLine';
import { Strip } from './Strip';
import { StripResizeHandle } from './StripResizeHandle';
import { STRIP_WIDTH_PROPERTY } from './stripWidth';
import type { ViewerState } from './viewerState';

/**
 * The open spread (or page) of a book view with its status line, and beside it the strip at the width the user gave it.
 * The spread takes the focus as `focusKey` changes: a tool picked from a menu or Atlas's sheet leaves it there, where the
 * arrow keys and Space stay the control's, so the pages turn while the square is looked for.
 */
export function BookPages({ viewer, focusKey, onUndo }: { viewer: ViewerState; focusKey: string | null; onUndo: () => void }): React.JSX.Element {
  const { settings } = usePanel();
  const stripWidth = useSyncExternalStore(settings.subscribe, () => settings.getSnapshot().stripWidth);
  const grid = useRef<HTMLDivElement>(null);
  return (
    <div ref={grid} className="asi-book__main" style={{ [STRIP_WIDTH_PROPERTY]: `${stripWidth}px` } as React.CSSProperties}>
      <div className="asi-book__spread">
        <SpreadView roomKey="book" renderPage={(slot) => <PageView {...slot} />} focusKey={focusKey} />
        <StatusLine viewer={viewer} />
        <StripResizeHandle grid={grid} width={stripWidth} onResize={(width) => settings.setStripWidth(width)} />
      </div>
      <Strip onUndo={onUndo} />
    </div>
  );
}
