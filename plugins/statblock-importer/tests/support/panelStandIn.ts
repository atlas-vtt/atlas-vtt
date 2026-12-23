import type { App } from 'obsidian';
import type { BookSession } from '../../src/book/BookSession';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { Panel } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';

/** The one value a book's panel gives its parts, for `session`: `parts` are what the test reads or counts, the rest does nothing. */
export function panelOf(session: BookSession, parts: Partial<Omit<Panel, 'session'>> = {}): Panel {
  return {
    session,
    app: {} as App,
    settings: {} as ImporterSettings,
    keys: new ScanKeys(),
    name: { subscribe: () => () => undefined, getSnapshot: () => session.fileName.replace(/\.pdf$/i, '') },
    collectionId: () => null,
    showLibrary: () => undefined,
    pickPdf: () => undefined,
    showFull: () => undefined,
    hold: () => () => undefined,
    setShape: () => undefined,
    widen: () => false,
    canWiden: () => false,
    ...parts,
  };
}
