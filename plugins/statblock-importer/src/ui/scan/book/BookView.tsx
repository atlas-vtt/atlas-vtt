import React, { useEffect, useRef, useState } from 'react';
import { CutOutShown } from '../../cut/CutOutShown';
import { usePageCount } from '../../panel/PanelContext';
import { useExtractionState } from '../useExtraction';
import { BookViewProvider } from './BookContext';
import { BookBar } from './BookBar';
import { ExistingDialog } from './ExistingDialog';
import { SaveDialog } from './SaveDialog';
import { SystemDialog } from './SystemDialog';
import { FixesDialog } from './FixesDialog';
import { BookPages } from './BookPages';
import type { ViewerAction, ViewerState } from './viewerState';
import { useTeaching } from './useTeaching';
import { useTurnDrawn } from './revealPlace';
import { useUndoKeys } from './useUndoKeys';
import { useBookViewValue } from './useBookViewValue';

/**
 * The book under review: its bar, the open spread (or page) with every statblock's box on its page,
 * and beside it the strip with the lists of its statblocks and its tokens, on the pages it shares with the reader,
 * with the keys `useBookViewValue` gives it. The arrow keys, Space and Shift+Space turn its spreads or pages unless a
 * dialog over the book holds them.
 */
export function BookView({ viewer, dispatch, onUndo }: { viewer: ViewerState; dispatch: React.Dispatch<ViewerAction>; onUndo: () => void }): React.JSX.Element {
  const [asking, setAsking] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [listing, setListing] = useState(false);
  const tool = viewer.tool;
  const value = useBookViewValue(viewer, dispatch);
  const { keys } = value;
  const pageCount = usePageCount();
  useEffect(() => keys.use((step) => dispatch({ type: 'step', step, pageCount })), [keys, dispatch, pageCount]);

  const armed = tool.kind === 'browse' || tool.kind === 'mark' ? null : tool.kind === 'box' ? `box:${tool.partOf ?? ''}` : tool.kind === 'point' ? `point:${tool.statblockId}:${tool.key}` : tool.for.kind === 'token' ? 'token' : `art:${tool.for.statblockId}`;
  useTeaching();
  useUndoKeys(viewer, dispatch, keys);
  useTurnDrawn(viewer.turn, dispatch);
  // The token tool leaves the viewer the two share on tokens.
  // Where none is drawn yet, the next drag draws the first.
  const first = useExtractionState((state) => state.step === 'book' && state.draft?.statblocks.length === 0);
  const opensOn = useRef(first);
  useEffect(() => {
    dispatch({ type: 'mode', mode: 'statblocks' });
    if (opensOn.current) dispatch({ type: 'addBox' });
  }, [dispatch]);
  // What an import did is said over the list of what it took.
  const ended = useExtractionState((state) => (state.step === 'saved' ? state.summary : null));
  useEffect(() => {
    if (!ended) return;
    // The list of what it took: the tokens where it took nothing else.
    dispatch({ type: 'mode', mode: ended.notes.length === 0 && (ended.library !== null || ended.tokens > 0) ? 'tokens' : 'statblocks' });
    dispatch({ type: 'back' });
  }, [ended, dispatch]);

  return (
    <BookViewProvider value={value}>
      <div className="asi-book" data-mode={viewer.mode}>
        <BookBar onOptions={() => setAsking(true)} onSystem={() => setChoosing(true)} onFixes={() => setListing(true)} onUndo={onUndo} />
        <BookPages viewer={viewer} focusKey={armed} onUndo={onUndo} />
      </div>
      <CutOutShown />
      <SaveDialog open={asking} onClose={() => setAsking(false)} />
      <SystemDialog open={choosing} onClose={() => setChoosing(false)} />
      <FixesDialog open={listing} onClose={() => setListing(false)} />
      <ExistingDialog />
    </BookViewProvider>
  );
}
