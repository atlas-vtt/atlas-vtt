import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { createCutStage } from '../../cut/cutStage';
import { useBookSession, usePanel } from '../../panel/PanelContext';
import { useBookWork, useExtractionState, useTeaches } from '../useExtraction';
import { ArtSources } from './artSources';
import type { BookView } from './BookContext';
import { bookArtMaker } from './useBookArt';
import { useDrawn } from './useDrawn';
import type { ViewerAction, ViewerState } from './viewerState';
import { WordCache } from './wordCache';

/**
 * What the parts of a book view share, as Extract and the token tool make it: the art's addresses, the words a pointing
 * snaps to, where a drawn square goes (`useDrawn`, which `tokensOnly` is handed on to), and the book's keys. Escape puts
 * back a square or frame being moved, lets go of the square or box being drawn, then of picking art, adding a statblock or
 * pointing at a value, puts away a value's card, then the grips of the statblock picked, then goes back from what is open in the strip; else it is the tool's to leave,
 * but right after a box, whose tool ended by itself, it leaves nothing.
 */
export function useBookViewValue(viewer: ViewerState, dispatch: React.Dispatch<ViewerAction>, tokensOnly = false): BookView {
  const work = useBookWork();
  const session = useBookSession();
  const { app, keys } = usePanel();
  const tool = viewer.tool;
  const art = useMemo(() => new ArtSources(bookArtMaker(app, session.document, session.cutOuts)), [app, session]);
  useEffect(() => () => art.dispose(), [art]);
  // A pictured page is read from its recognised lines, so a value is pointed at in those: read anew once there are more of them.
  const recognised = useTeaches() && work.recognition !== null;
  const pictured = useExtractionState((state) => state.pictured);
  const words = useMemo(() => new WordCache((page) => {
    const lines = recognised || pictured.includes(page) ? work.recognisedLines(page) : null;
    return lines ? Promise.resolve(lines) : session.document.pageText(page, work.letters);
  }), [session, work, recognised, pictured]);

  const escapes = viewer.picked || (viewer.mode === 'tokens' ? viewer.token : viewer.shown) !== null || viewer.boxed || viewer.edit !== null || tool.kind === 'box' || tool.kind === 'point' || viewer.card !== null || viewer.mark !== null || tool.kind === 'mark' || (tool.kind === 'crop' && (tool.drag !== null || tool.for.kind === 'art'));
  useEffect(() => (escapes ? keys.useEscape(() => {
    dispatch({ type: 'cancel' });
    return true;
  }) : undefined), [keys, dispatch, escapes]);

  const [stage] = useState(createCutStage);
  const drawn = useDrawn(tool, dispatch, words, stage, tokensOnly);
  return useMemo((): BookView => ({ viewer, dispatch, drawn, art, keys, words, stage }), [viewer, dispatch, drawn, art, keys, words, stage]);
}
