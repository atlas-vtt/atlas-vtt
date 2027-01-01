import type { WidenFrom } from '../../panels/panelGeometry';
import React, { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import type { Atlas } from '../../atlas/atlas';
import type { BookSession } from '../../book/BookSession';
import type { BookLibrary } from '../../library/BookLibrary';
import type { PanelShape } from '../../panels/panelShape';
import type { ImporterSettings } from '../../plugin/importerSettings';
import type { ScanKeys } from '../read/scanKeys';
import type { KeptView } from './keptView';
import { ViewChoices } from './viewChoices';

/** The book's name as its panel shows it: the one Atlas's library gives it, else its PDF's. */
export interface BookName {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => string;
}

/**
 * What a book's panel gives every part of it, one value for as long as the panel shows the book: the book's session,
 * the importer's settings, the panel's keys, and the ways out of the book.
 */
export interface Panel {
  readonly session: BookSession;
  readonly app: App;
  readonly settings: ImporterSettings;
  readonly keys: ScanKeys;
  readonly name: BookName;
  /** The Atlas collection the book is in now, as the library holds it; `null` for none known. */
  readonly collectionId: () => string | null;
  /** Closes the book and shows the books on Atlas's Books tab. */
  readonly showLibrary: () => void;
  /** Opens the PDF picker. */
  readonly pickPdf: () => void;
  /** Closes this view of the book, as its panel's close button does; none where the book has no panel of its own (Atlas's DM screen). */
  readonly close?: () => void;
  /** Stashes this view of the book, as its panel's stash button does; none where the book has no panel of its own. */
  readonly stash?: () => void;
  /** Shows the panel over the whole view. */
  readonly showFull: () => void;
  /** Holds the book's panel where it is while the book is busy (`PanelHandle.hold`); the function returned lets go. */
  readonly hold: () => () => void;
  /** Keeps the panel's floating box in `shape`, or in none (`PanelHandle.setShape`). */
  readonly setShape: (shape: PanelShape | null) => void;
  /** Widens a floating panel where the view has the room (`PanelHandle.widen`); none other widens. */
  readonly widen: (by: number, from?: WidenFrom) => boolean;
  readonly canWiden: (by: number, from?: WidenFrom) => boolean;
  /** What the book's last view left for this one (`keptView.ts`), written as this one changes; none outside a panel or window. */
  readonly kept?: KeptView;
  /** Which view of the book this is (`bookViews.ts`); none outside a panel or window, where the book has one view. */
  readonly view?: PanelView;
}

/** A place to open in another view of the book: a page, and the height on it to show (page points). */
export interface ViewPlace {
  readonly page: number;
  readonly top: number | null;
}

/** One view of a book among the views it may have open at once. */
export interface PanelView {
  /** 1 for the book's own view, 2 and on for further ones. */
  readonly number: number;
  readonly choices: ViewChoices;
  /** Opens `place` in a new view of the book; `false` where the book has as many views as it may. */
  readonly openView: (place: ViewPlace) => boolean;
  /** Whether the book may have one more view now. */
  readonly canOpenView: () => boolean;
}

const PanelContext = createContext<Panel | null>(null);

/** The keys of the book's panel; `null` outside one. */
export const usePanelKeys = (): ScanKeys | null => useContext(PanelContext)?.keys ?? null;

export function PanelProvider({ value, children }: { value: Panel; children: React.ReactNode }): React.JSX.Element {
  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}

export function usePanel(): Panel {
  const panel = useContext(PanelContext);
  if (!panel) throw new Error('This part of the book needs its panel.');
  return panel;
}

/** Reads, at each call, the Atlas collection the book `sha256` is in, as `library` holds it (`Panel.collectionId`). */
export function collectionOf(library: Pick<BookLibrary, 'getSnapshot'>, sha256: string): () => string | null {
  return () => library.getSnapshot().books.find((book) => book.sha256 === sha256)?.collectionId ?? null;
}

/** The book's name, as its panel shows it. */
export function useBookName(): string {
  const { name } = usePanel();
  return useSyncExternalStore(name.subscribe, name.getSnapshot);
}

export function useBookSession(): BookSession {
  return usePanel().session;
}

/** How many pages the book has. */
export function usePageCount(): number {
  return useBookSession().document.info.pageCount;
}

/** What Atlas offers now; `null` without. */
export function useAtlas(): Atlas | null {
  const { atlas } = useBookSession();
  return useSyncExternalStore(atlas.subscribe, atlas.getSnapshot);
}

/** The choices of the view the panel shows: its own, or the book's where the book has one view. */
export function useViewChoices(): ViewChoices {
  const { session, view } = usePanel();
  const book = useMemo(() => new ViewChoices(session, true), [session]);
  return view?.choices ?? book;
}
