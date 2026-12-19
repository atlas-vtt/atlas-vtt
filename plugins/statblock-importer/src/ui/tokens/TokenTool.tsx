import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { extractsIn } from '../../plugin/extracts';
import { useBookSession } from '../panel/PanelContext';
import { UndoDialog } from '../scan/UndoDialog';
import { useExtractionStateOr, useOptionalBookWork } from '../scan/useExtraction';
import { BookViewProvider } from '../scan/book/BookContext';
import { SaveDialog } from '../scan/book/SaveDialog';
import { StatusLine } from '../scan/book/StatusLine';
import { useBookViewValue } from '../scan/book/useBookViewValue';
import { useToolHosts } from '../tools/toolHosts';
import type { ToolProps } from '../tools/toolViews';
import { TokenLayer } from './TokenLayer';
import { TokenImport } from './TokenImport';
import { TokenSide } from './TokenSide';

/**
 * The tool at work on the book's draft: its layer on each page in view, its line over the spread, its count and Import
 * in the bar, its list, its dialogs.
 */
function TokensOn({ viewer, dispatch, side }: ToolProps): React.JSX.Element {
  const tokensOnly = !extractsIn(useBookSession());
  const value = useBookViewValue(viewer, dispatch, tokensOnly);
  const hosts = useToolHosts();
  const [asking, setAsking] = useState(false);
  const [undoing, setUndoing] = useState(false);
  return (
    <BookViewProvider value={value}>
      {side && <TokenSide tokensOnly={tokensOnly} onUndo={() => setUndoing(true)} />}
      {hosts.bar && createPortal(<TokenImport tokensOnly={tokensOnly} listShown={side} onOptions={() => setAsking(true)} onUndo={() => setUndoing(true)} />, hosts.bar)}
      {[...hosts.pages].map(([page, host]) => createPortal(<TokenLayer page={page} />, host, `page-${page}`))}
      {hosts.spread && createPortal(<StatusLine viewer={viewer} />, hosts.spread)}
      <SaveDialog tokensOnly={tokensOnly} open={asking} onClose={() => setAsking(false)} />
      <UndoDialog tokensOnly={tokensOnly} open={undoing} onClose={() => setUndoing(false)} />
    </BookViewProvider>
  );
}

/**
 * Making tokens, a tool of the reader: squares drawn on the pages become tokens, named and shown in Atlas's ring in the
 * list beside the pages, imported into a collection of Atlas's library, and taken back. The book's work is made as the
 * tool first comes on, and the pages draw tokens while it is on.
 */
export function TokenTool(props: ToolProps): React.JSX.Element | null {
  const session = useBookSession();
  const work = useOptionalBookWork();
  const drafted = useExtractionStateOr((state) => state.draft !== null, false);
  const { dispatch } = props;
  useEffect(() => {
    if (!work) session.open();
  }, [session, work]);
  useEffect(() => dispatch({ type: 'mode', mode: 'tokens' }), [dispatch]);
  return work && drafted ? <TokensOn {...props} /> : null;
}
