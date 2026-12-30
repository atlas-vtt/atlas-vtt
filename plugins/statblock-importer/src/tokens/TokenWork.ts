import type { App } from 'obsidian';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { AtlasSource } from '../atlas/atlas';
import type { CutOuts } from '../cutOut/work/CutOuts';
import type { PdfDocument } from '../book/pdfDocument';
import type { ReadonlyStore } from '../extract/Extraction';
import { initialExtractionState, type ExtractionState } from '../extract/extractionState';
import { draftOf, type BookDraft, type DraftPdf } from '../scanJob/book/bookDraft';
import { ScanBook } from '../scanJob/book/ScanBook';
import { nextTurn, obsidianNoteVault } from '../scanJob/noteWriter';
import { Autosave, type AutosaveTarget } from '../store/autosave';

/**
 * Making tokens of a Book, in a build that extracts no statblocks: squares drawn on its pages, named, imported into a
 * collection of Atlas's library and taken back. They live in the Book's Draft, which a build that extracts shares; what
 * such a build kept in it (statblocks, their art and notes) is neither shown nor changed here, and no Import writes it.
 * A Book never drafted gets a Draft, in the collection Atlas holds the Book in, whose file is written once its first
 * token is drawn and removed again once it holds neither a token nor what an import made: a Book only opened writes none.
 */

export interface TokenWorkDeps {
  readonly app: App;
  readonly document: PdfDocument;
  /** Cuts the figures out of squares that ask for it; `null` where nothing can. */
  readonly cutOuts?: CutOuts | null;
  readonly pdf: DraftPdf;
  /** The Draft as its file holds it; `null` for a Book never drafted. */
  readonly draft: BookDraft | null;
  /** The collection the Book is in, as its entry keeps it, which a new Draft's tokens go into; `null` for none known. */
  readonly collectionId: string | null;
  readonly drafts: AutosaveTarget<BookDraft>;
  readonly atlas: AtlasSource;
  /** What the folder of a Book whose file has no name is called, where tokens go as pictures without Atlas's library. */
  readonly unnamed: string;
  /** What a token without a name is called. */
  readonly unnamedToken: string;
}

/**
 * Where the Draft is written: a Draft kept before always, as it may hold what a build that extracts left in it; a new
 * one while it holds a token or what an import made, and its file goes again once it holds neither.
 */
function writtenOnceDrawn(drafts: AutosaveTarget<BookDraft>, kept: boolean): AutosaveTarget<BookDraft> {
  let written = false;
  return {
    write: (draft) => {
      if (kept || draft.tokens.length > 0 || draft.library.length > 0 || draft.saved.length > 0) {
        written = true;
        return drafts.write(draft);
      }
      if (!written) return Promise.resolve();
      written = false;
      return drafts.remove(draft.pdf.sha256);
    },
    remove: (sha256) => drafts.remove(sha256),
  };
}

export class TokenWork {
  readonly store: ReadonlyStore<ExtractionState>;
  /** The Draft's tokens: their edits, the Import of them alone, Undo. */
  readonly book: ScanBook;
  // It teaches and recognises nothing: the parts of the book view it shares with an extraction read these.
  readonly teacher = null;
  readonly frames = null;
  readonly history = null;
  readonly recognition = null;
  readonly teaches = false;
  readonly teachesOverScan = false;
  readonly recognisedLines = (): null => null;
  readonly letters = null;
  private readonly state: StoreApi<ExtractionState>;

  constructor(deps: TokenWorkDeps) {
    const { app, document, pdf } = deps;
    const initial = initialExtractionState(pdf.fileName, deps.unnamed);
    const draft = deps.draft ?? { ...draftOf(pdf, [], { templateId: null, createMode: 'new', folder: initial.folder }), collectionId: deps.collectionId };
    this.state = createStore<ExtractionState>()(() => ({ ...initial, step: 'book', draft }));
    this.store = this.state;
    this.book = new ScanBook({
      store: this.state,
      vault: () => obsidianNoteVault(app),
      picture: (crop, side) => document.picture(crop.page, crop.rect, side),
      cutOut: (crop, ring, side) => deps.cutOuts?.fineToken(crop, ring, side) ?? Promise.resolve(null),
      withPictureHelpers: (pages, use) => (document.withPictureHelpers ? document.withPictureHelpers(pages, use) : use()),
      vaultPicture: (path) => Promise.reject(new Error(`A token is drawn from the book's pages, not from ${path}.`)),
      readBox: () => Promise.resolve(null),
      atlas: () => deps.atlas.getSnapshot(),
      autosave: new Autosave<BookDraft>(writtenOnceDrawn(deps.drafts, deps.draft !== null), 'draft'),
      pdf,
      names: { unnamed: deps.unnamed, token: deps.unnamedToken },
      pause: nextTurn,
      tokensOnly: true,
    });
    if (deps.draft) this.book.edit({ type: 'seen', pdf });
  }

  /** An Import runs, which draws with the PDF. */
  get busy(): boolean {
    return this.book.busy;
  }

  /** The book is forgotten: the Draft's file goes once an Import under way has stopped. */
  forget(): Promise<void> {
    return this.book.forget();
  }

  /** Resolves once the Draft has written what it holds. */
  dispose(): Promise<void> {
    return this.book.close();
  }
}
