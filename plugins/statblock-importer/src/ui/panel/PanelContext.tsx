import type { WidenFrom } from '../../panels/panelGeometry';
import React, { createContext, useContext, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import type { Atlas } from '../../atlas/atlas';
import type { BookSession } from '../../book/BookSession';
import type { PanelShape } from '../../panels/panelShape';
import type { ImporterSettings } from '../../plugin/importerSettings';
import type { ScanKeys } from '../read/scanKeys';
import type { KeptView } from './keptView';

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
  /** Closes the book and shows the books on Atlas's Books tab. */
  readonly showLibrary: () => void;
  /** Opens the PDF picker. */
  readonly pickPdf: () => void;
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
}

const PanelContext = createContext<Panel | null>(null);

export function PanelProvider({ value, children }: { value: Panel; children: React.ReactNode }): React.JSX.Element {
  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}

export function usePanel(): Panel {
  const panel = useContext(PanelContext);
  if (!panel) throw new Error('This part of the book needs its panel.');
  return panel;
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
