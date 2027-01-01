import type { App } from 'obsidian';
import type { BookSession } from '../../src/book/BookSession';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { Panel } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';

/** A vault that holds every file it is asked for. */
const VAULT = { on: () => ({}), offref: () => undefined, getAbstractFileByPath: (path: string) => ({ path }) };

/** The one value a book's panel gives its parts, for `session`: `parts` are what the test reads or counts, the rest does nothing. */
export function panelOf(session: BookSession, parts: Partial<Omit<Panel, 'session'>> = {}): Panel {
  return {
    session,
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
    app: (parts.app && 'vault' in parts.app ? parts.app : Object.assign({ vault: VAULT }, parts.app)) as App,
  };
}
