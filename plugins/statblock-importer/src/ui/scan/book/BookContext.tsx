import React, { createContext, useContext } from 'react';
import type { BookDraft, Crop } from '../../../scanJob/book/bookDraft';
import { useExtractionState } from '../useExtraction';
import type { CutStage } from '../../cut/cutStage';
import type { ScanKeys } from '../../read/scanKeys';
import type { ArtSources } from './artSources';
import type { WordCache } from './wordCache';
import type { ViewerAction, ViewerState } from './viewerState';

/** What the parts of the book view share: the viewer's state, its reducer, where a drawn square goes, the art's addresses, and the tab's keys. */
export interface BookView {
  readonly viewer: ViewerState;
  readonly dispatch: React.Dispatch<ViewerAction>;
  /** A square or box drawn on a page: a statblock's art, a new token or a statblock the reading missed, as the tool says. */
  readonly drawn: (crop: Crop) => void;
  readonly art: ArtSources;
  readonly keys: ScanKeys;
  /** The words of the pages' text layer, which a pointing snaps to. */
  readonly words: WordCache;
  /** What the view shows of the figures cut out of the book's squares. */
  readonly stage: CutStage;
}

const BookViewContext = createContext<BookView | null>(null);

export function BookViewProvider({ value, children }: { value: BookView; children: React.ReactNode }): React.JSX.Element {
  return <BookViewContext.Provider value={value}>{children}</BookViewContext.Provider>;
}

export function useBookView(): BookView {
  const view = useContext(BookViewContext);
  if (!view) throw new Error('This part of the book needs its view.');
  return view;
}

/** The book's draft; the book view shows only while there is one. */
export function useDraft(): BookDraft {
  const draft = useExtractionState((state) => state.draft);
  if (!draft) throw new Error('The book view needs a draft.');
  return draft;
}
