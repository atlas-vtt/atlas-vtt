import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { extractsIn } from '../../plugin/extracts';
import { CutOutShown } from '../cut/CutOutShown';
import { holdsReading } from '../../scanJob/book/tokenDraft';
import { useBookSession } from '../panel/PanelContext';
import { UndoDialog } from '../scan/UndoDialog';
import { useExtractionState, useExtractionStateOr, useOptionalBookWork } from '../scan/useExtraction';
import { BookViewProvider } from '../scan/book/BookContext';
import { savedTitle } from '../scan/book/BookSaved';
import { SaveDialog } from '../scan/book/SaveDialog';
import { StatusLine } from '../scan/book/StatusLine';
import { useBookViewValue } from '../scan/book/useBookViewValue';
import { useToolHosts } from '../tools/toolHosts';
import type { ToolProps } from '../tools/toolViews';
import { TokenLayer } from './TokenLayer';
import { TokenBarEnd } from './TokenBarEnd';
import { useEndRoom } from './useEndRoom';
import { useLeaveWithImport } from './useLeaveWithImport';
import { TokenSide } from './TokenSide';

/**
 * The tool at work on the book's draft: its layer on each page in view, its line over the spread, its panel at the
 * right (in a compact reader a sheet, its button, count and Import at the bar's end), its dialogs.
 */
function TokensOn({ viewer, dispatch, end }: ToolProps): React.JSX.Element {
  // A book not read for its statblocks yet has none to import beside its tokens.
  const unread = useExtractionState((state) => !holdsReading(state.draft));
  const tokensOnly = !extractsIn(useBookSession()) || unread;
  const value = useBookViewValue(viewer, dispatch, tokensOnly);
  const hosts = useToolHosts();
  const [asking, setAsking] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const openOptions = useCallback(() => setAsking(true), []);
  const closeOptions = useCallback(() => setAsking(false), []);
  const openUndo = useCallback(() => setUndoing(true), []);
  const closeUndo = useCallback(() => setUndoing(false), []);
  const { compact, setOpen } = end;
  // The list is a sheet over the pages there.
  const closeSheet = useCallback(() => { if (compact) setOpen(false); }, [compact, setOpen]);
  // A list put away, or in whose place an import is told, comes back as the list.
  const saved = useExtractionState((state) => state.step === 'saved');
  useEffect(() => {
    if (!end.open || saved) dispatch({ type: 'back' });
  }, [end.open, saved, dispatch]);
  const pageHosts = useMemo(() => [...hosts.pages], [hosts.pages]);
  useEndRoom(!end.compact);
  useLeaveWithImport();
  // Said as an import ends, by a region that stands while the tool is on: one shown with its text is not read.
  const told = useExtractionState((state) => (state.step === 'saved' && state.summary ? savedTitle(state.summary) : ''));
  return (
    <BookViewProvider value={value}>
      <p className="asi-visually-hidden" role="status">{told}</p>
      {end.open && <TokenSide tokensOnly={tokensOnly} onOptions={openOptions} onUndo={openUndo} />}
      {end.compact && hosts.bar && createPortal(<TokenBarEnd tokensOnly={tokensOnly} open={end.open} onOpen={end.setOpen} onOptions={openOptions} onUndo={openUndo} />, hosts.bar)}
      {pageHosts.map(([page, host]) => createPortal(<TokenLayer page={page} />, host, `page-${page}`))}
      {hosts.spread && createPortal(<StatusLine viewer={viewer} />, hosts.spread)}
      <CutOutShown onTouch={closeSheet} />
      <SaveDialog tokensOnly={tokensOnly} open={asking} onClose={closeOptions} />
      <UndoDialog tokensOnly={tokensOnly} open={undoing} onClose={closeUndo} />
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
