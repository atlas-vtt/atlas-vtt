import type { WidenFrom } from '../../panels/panelGeometry';
import type { App } from 'obsidian';
import type { BookSession } from '../../book/BookSession';
import type { BookSessions } from '../../book/BookSessions';
import type { BookLibrary } from '../../library/BookLibrary';
import type { LibraryBook } from '../../library/libraryModel';
import type { PanelHandle } from '../../panels/LayerPanel';
import type { PanelShape } from '../../panels/panelShape';
import type { Importer } from '../../plugin/Importer';
import type { ImporterSettings } from '../../plugin/importerSettings';

/** What a book's panel reaches of the importer before and around its book: the books, their sessions, the settings and the ways out. */
export interface PanelImporter {
  readonly app: App;
  readonly settings: ImporterSettings;
  readonly library: BookLibrary;
  readonly sessions: BookSessions;
  /** The book's session: this one's, else one made by opening its PDF; `null` where its PDF cannot be found. */
  readonly openBook: (sha256: string) => Promise<BookSession | null>;
  /** Opens the PDF picker. */
  readonly pickPdf: () => void;
  /** Asks for the book's PDF, which must have its hash, and opens the book with it. */
  readonly findPdf: (book: Pick<LibraryBook, 'sha256' | 'title'>) => void;
  /** Closes the book and shows the books, on the Books tab of Atlas's asset manager. */
  readonly showLibrary: () => void;
  /** Closes this view of the book, as its panel's close button does. */
  readonly close: () => void;
  /** Stashes this view of the book, as its panel's stash button does; a window of its own has no stash and stays. */
  readonly stash: () => void;
  /** Shows the panel over the whole view. */
  readonly showFull: () => void;
  /** Keeps the panel's floating box in `shape`, or in none. */
  readonly setShape: (shape: PanelShape | null) => void;
  /** Calls `listener` once as the panel starts to go. */
  readonly onClosing: (listener: () => void) => () => void;
  /** Holds the panel where it is (`PanelHandle.hold`). */
  readonly hold: () => () => void;
  /** Widens the floating panel where the view has the room (`PanelHandle.widen`), or says whether it could. */
  readonly widen: (by: number, from?: WidenFrom) => boolean;
  readonly canWiden: (by: number, from?: WidenFrom) => boolean;
}

/** The parts of the importer a panel is made from. */
export type PanelParts = Pick<Importer, 'app' | 'settings' | 'library' | 'sessions' | 'openBook' | 'pickPdf' | 'findPdf' | 'openBooks'>;

/** A panel's view of the importer over the Atlas view: the books are on the Books tab of Atlas's asset manager, and a PDF found again opens the book. */
export function panelImporter(importer: PanelParts, overlay: Pick<PanelHandle, 'close' | 'stash' | 'setMode' | 'setShape' | 'onClosing' | 'hold' | 'widen' | 'canWiden'>): PanelImporter {
  return {
    app: importer.app,
    settings: importer.settings,
    library: importer.library,
    sessions: importer.sessions,
    openBook: (sha256) => importer.openBook(sha256),
    pickPdf: () => importer.pickPdf(),
    findPdf: (book) => importer.findPdf(book),
    showLibrary: () => {
      overlay.close();
      importer.openBooks();
    },
    close: () => overlay.close(),
    stash: () => overlay.stash(),
    showFull: () => overlay.setMode('full'),
    setShape: (shape) => overlay.setShape(shape),
    onClosing: (listener) => overlay.onClosing(listener),
    hold: () => overlay.hold(),
    widen: (by, from) => overlay.widen(by, from),
    canWiden: (by, from) => overlay.canWiden(by, from),
  };
}
