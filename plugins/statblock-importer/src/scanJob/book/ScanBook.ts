import type { StoreApi } from 'zustand/vanilla';
import { ComingEdits } from './comingEdits';
import { bookTag } from './bookTag';
import type { Atlas } from '../../atlas/atlas';
import { folderIn, type NoteVault } from '../noteWriter';
import { bookStatblocks, type BoxUnderWay, type CreateMode, type ExtractionState, type ScanStep } from '../../extract/extractionState';
import type { BoxReading } from '../reading/statblockReader';
import { plainDoubt } from '../doubtKind';
import type { ReadStatblock } from '../scanJobTypes';
import type { DraftPdf } from '../../book/pdfRecord';
import { draftOf, type BookDraft, type Crop } from './bookDraft';
import { holdsReading, withTokensOf } from './tokenDraft';
import type { PlanNames } from './bookPlan';
import { messageOf, saveBook, type BookSaveInput } from './bookSave';
import type { Autosave } from '../../store/autosave';
import { boxStatblock, draftReducer, QUIET_ACTIONS, type DraftAction } from './draftReducer';
import { mayShowTokens } from './chosenTokens';
import { lookExisting } from './existingLookup';
import type { CutTokenArt } from './libraryTokens';
import { ImportJournal, wroteAnything } from './importJournal';
import { ImportLeave, type ImportOutcome, type LeaveListener } from './importLeave';
import { endedImport, undoImport } from './importUndo';
import { draftTemplates } from './draftTemplates';
import type { ExistingAnswer, Matches } from './existingMatches';
import { leaveOut, withoutGone } from './linkExisting';
import { readInFrame } from './ownWork';
import { saveSummary } from './saveSummary';
import { listLibraryNow } from './libraryTokens';
import { readNotes } from './vaultNotes';

/**
 * A scan job's book under review: made from the fit card's choice, changed only through the draft's reducer and written
 * to its file a moment after each change, saved as one (its tokens into Atlas's library where Atlas offers it), and
 * taken back. What the user changed in the notes saves wrote is taken back into the draft when asked and before every
 * save. The draft stays after a save, so the book can be opened again to pick more. A book forgotten or closed with its
 * job takes no change after, and a save under way stops before its next file.
 */

export interface ScanBookDeps {
  readonly store: StoreApi<ExtractionState>;
  readonly vault: () => NoteVault;
  /** The square of a page as a PNG; `side` caps the rendered square in pixels for Atlas tokens. */
  readonly picture: (crop: Crop, side?: number) => Promise<ArrayBuffer>;
  /** The figure cut out of a square that asks for it, for a token in `ring`; `null` where none was found. */
  readonly cutOut?: CutTokenArt;
  /** Opens helper PDF workers while a batch of token pictures renders across `pagesNeeded` distinct pages. */
  readonly withPictureHelpers?: <T>(pagesNeeded: number, use: () => Promise<T>) => Promise<T>;
  /** A picture of the vault, by its path, as Atlas's library takes it. */
  readonly vaultPicture: (path: string) => Promise<ArrayBuffer>;
  /** A box of a page read as one statblock; `null` once the job is closed. */
  readonly readBox: (box: Crop) => Promise<BoxReading | null>;
  /** What was read in the boxes is laid over the Draft: its templates are to hold it. */
  readonly laid?: () => void;
  readonly autosave: Autosave<BookDraft>;
  /** Atlas as it is now; `null` without. */
  readonly atlas: () => Atlas | null;
  readonly pdf: DraftPdf;
  readonly names: PlanNames;
  readonly pause: () => Promise<void>;
  /** Hears each action on the Draft before it is done. */
  readonly edited?: (before: BookDraft, after: BookDraft, action: DraftAction) => void;
  /** Hears of the files an Undo took back that its Import had made. */
  readonly notesGone?: (paths: readonly string[]) => Promise<void>;
  /**
   * An Import writes the Draft's tokens alone, whatever scope the Draft keeps, with no template, and takes nothing back
   * from the notes earlier Imports wrote: the book of a build that makes tokens and extracts no statblocks (`TokenWork`).
   */
  readonly tokensOnly?: true;
}

/** A save under way: stopped by its controller, `done` once it has stopped or ended. */
interface SaveRun {
  readonly controller: AbortController;
  readonly done: Promise<void>;
}

export class ScanBook {
  private boxes = 0;
  /** What boxes read by themselves held, for a statblock framed so again. */
  private readonly drawn: ReadStatblock[] = [];
  private run: SaveRun | null = null;
  /** A note changed while a save ran: it is read once the save has ended. */
  private readAfterSave = false;
  private closed = false;
  /** What the user did that changes the draft in a moment; an Import waits for it. */
  readonly coming = new ComingEdits();
  /** What the Import under way did so far: one that stopped or failed partway goes on in it when pressed again. */
  private journal: ImportJournal | null = null;

  private readonly leaveListeners = new Set<LeaveListener>();

  constructor(private readonly deps: ScanBookDeps) {}

  /** Hears each import that leaves the book for Atlas (`ImportLeave`); the function returned stops hearing. */
  onLeave(listener: LeaveListener): () => void {
    this.leaveListeners.add(listener);
    return () => { this.leaveListeners.delete(listener); };
  }

  private get state(): ExtractionState {
    return this.deps.store.getState();
  }

  /** Opens the book on what was read, with the template chosen for it and its folder. */
  open(mode: CreateMode): void {
    const { templateId, folder, templates, schema } = this.state;
    if (this.closed || !templates) return;
    const draft = withTokensOf(draftOf(this.deps.pdf, [], { templateId, createMode: mode, folder }, schema), this.state.draft);
    this.deps.store.setState({ draft, step: 'book', saving: { kind: 'idle' }, undone: null, summary: null });
    this.refit();
    this.deps.autosave.schedule(draft);
  }

  /** The templates the notes name, the book's and its other kinds', worked out again from the vault's templates as they are now. */
  refit(): void {
    const { draft, templates, fits } = this.state;
    if (!draft || !templates) return;
    try {
      this.deps.store.setState(draftTemplates(draft, bookStatblocks(this.state), templates, fits, this.deps.names.unnamed));
    } catch (error: unknown) {
      // Without a template the book cannot be saved; the book says why.
      this.deps.store.setState({ template: null, saving: { kind: 'failed', message: messageOf(error) } });
    }
  }

  edit(action: DraftAction): void {
    const { draft } = this.state;
    if (this.closed || !draft) return;
    const next = draftReducer(draft, action);
    this.deps.edited?.(draft, next, action);
    if (next === draft) return;
    // What the last undo did is said until the book is changed again.
    this.deps.store.setState(this.state.undone && !QUIET_ACTIONS.has(action.type) ? { draft: next, undone: null } : { draft: next });
    if (action.type === 'chooseSystem' || action.type === 'chooseMode' || action.type === 'chooseTemplate' || next.schema !== draft.schema) this.refit();
    this.deps.autosave.schedule(next);
  }

  /** Reads the box the user drew around statblock `id` as one, shown on its page meanwhile; where nothing could be read it says so. */
  async readBox(id: string, box: Crop): Promise<void> {
    const underWay: BoxUnderWay = { key: ++this.boxes, ...box };
    this.deps.store.setState((state) => ({ adding: [...state.adding, underWay] }));
    const reading = await this.deps.readBox(box).catch((error: unknown): BoxReading => {
      console.error('[Atlas Books] The box could not be read', error);
      return { fields: {}, doubts: [plainDoubt('box-unread')] };
    });
    if (reading) this.drawn.push(boxStatblock(id, box, reading));
    this.readAgain();
    this.deps.store.setState((state) => ({ adding: state.adding.filter((other) => other !== underWay) }));
  }

  /** Lays what was read of a book whose boxes are read one by one over the Draft again, each box as its statblock is framed now. */
  readAgain(): void {
    const { draft } = this.state;
    if (!draft) return;
    this.edit({ type: 'teach', statblocks: readInFrame(draft, this.drawn), template: draft.templateId });
    this.deps.laid?.();
  }

  /** Whether an Import is running, including before its progress card opens. */
  get busy(): boolean { return this.run !== null || this.state.saving.kind === 'saving'; }

  /** Takes into the draft what the user changed in the notes saves wrote; while a save runs, once it has ended. */
  readVault(): Promise<void> {
    if (!this.busy) return this.adopt().catch((error: unknown) => console.error('[Atlas Books] The saved notes could not be read', error));
    this.readAfterSave = true;
    return Promise.resolve();
  }

  /** Whether a save wrote the note at `path`. */
  recordsNote(path: string): boolean {
    return this.state.draft?.saved.some((file) => file.of.kind === 'note' && file.path === path) ?? false;
  }

  private async adopt(): Promise<void> {
    const { draft } = this.state;
    if (this.closed || !draft?.saved.some((file) => file.of.kind === 'note')) return;
    this.edit({ type: 'adopt', notes: await readNotes(this.deps.vault(), draft) });
  }

  /**
   * Writes the book; one that could not write everything can be pressed again, and goes on from what it wrote. Before
   * it writes, it looks for notes and tokens an earlier import made that the draft does not record, and asks about them
   * (`answer`); `answered` is a save after that answer.
   */
  async save(answered: { readonly leaveOut: Matches } | null = null): Promise<void> {
    const { draft, template, kindTemplates } = this.state;
    const templates = this.tokensAlone ? { book: null, kinds: {} } : template && { book: template, kinds: kindTemplates };
    if (this.closed || !draft || !templates || this.busy) return;
    const controller = new AbortController();
    const leave = new ImportLeave(this.leaveListeners);
    const write = async (): Promise<void> => leave.end(await this.write(this.state.draft ?? draft, templates, controller.signal, answered, leave.leave));
    // The book is held while it is waited for as while it is written.
    if (this.coming.any) this.deps.store.setState({ saving: { kind: 'saving', done: 0, total: 0 }, undone: null });
    const done = this.coming.any ? this.coming.all(controller.signal).then(write) : write();
    const run: SaveRun = { controller, done };
    this.run = run;
    await done;
    if (this.run === run) this.run = null;
    if (this.readAfterSave) {
      this.readAfterSave = false;
      await this.readVault();
    }
  }

  /** What the user answered about the notes and tokens the save found: Replace takes them into the draft, Skip leaves them out of this save. */
  async answer(answer: ExistingAnswer): Promise<void> {
    const { saving } = this.state;
    if (this.closed || saving.kind !== 'asking') return;
    this.deps.store.setState({ saving: { kind: 'idle' } });
    if (answer === 'cancel') return;
    if (answer === 'replace') this.edit({ type: 'link', matches: saving.matches, unnamed: this.deps.names.unnamed });
    await this.save({ leaveOut: answer === 'skip' ? saving.matches : [] });
  }

  private async write(started: BookDraft, templates: Pick<BookSaveInput, 'book' | 'kinds'>, signal: AbortSignal, answered: { readonly leaveOut: Matches } | null, onCreator: () => void): Promise<ImportOutcome> {
    const tokens = this.deps.atlas()?.tokens ?? null;
    let enteredSave = false;
    try {
      if (!this.deps.tokensOnly) await this.adopt();
      this.edit({ type: 'setFolder', folder: folderIn(this.deps.vault(), started.folder) });
      const adopted = this.scoped(this.state.draft ?? started);
      const matches = answered ? [] : await lookExisting(this.deps.vault(), tokens, withoutGone(adopted), this.deps.names);
      if (signal.aborted || matches.length > 0) {
        this.deps.store.setState({ saving: signal.aborted ? { kind: 'idle' } : { kind: 'asking', matches }, undone: null });
        return { kind: 'stopped' };
      }
      const draft = leaveOut(adopted, answered?.leaveOut ?? []);
      const journal = this.journal ?? new ImportJournal({ saved: draft.saved, library: draft.library, imported: draft.imported });
      this.journal = journal;
      const vault = this.deps.vault();
      const chosen = mayShowTokens(draft);
      const listed = tokens && draft.collectionId !== null && (chosen || draft.library.length > 0)
        ? await listLibraryNow(tokens, draft.collectionId, chosen ? null : new Set(draft.library.map((token) => token.tokenId)))
        : null;
      enteredSave = true;
      const result = await saveBook({
        vault: journal.vault(vault), draft, ...templates,
        picture: this.deps.picture, cutOut: this.deps.cutOut, vaultPicture: this.deps.vaultPicture, withPictureHelpers: this.deps.withPictureHelpers,
        names: this.deps.names,
        options: { pause: this.deps.pause, signal, onProgress: (done, total) => this.deps.store.setState({ saving: { kind: 'saving', done, total }, undone: null }) },
        tokens: journal.tokens(tokens), libraryNow: listed?.byId ?? null, knownByCollection: listed?.collectionIds,
        onCreator,
        tag: tokens ? await bookTag(this.deps.atlas(), this.deps.pdf) : null,
        record: (record) => void this.kept({ type: 'recordSaved', ...record }),
        // Whatever becomes of the rest, what was finished is not asked for again.
        ended: (finished) => this.edit({ type: 'imported', from: draft, finished, at: Date.now() }),
        pending: (pending) => this.kept({ type: 'tokenPending', ...pending }),
        pendingBatch: (pending) => this.kept({ type: 'tokenPending', ...pending }),
      });
      if (signal.aborted) {
        this.deps.store.setState({ saving: { kind: 'idle' }, ...this.unfinished() });
        // The next import finds what the user makes in a creator still open by what is pending.
        await (result.cutOff ? this.deps.autosave.flush() : this.kept({ type: 'clearPending' }));
        return { kind: 'stopped' };
      }
      if (result.failed.length > 0) {
        this.deps.store.setState({ saving: { kind: 'partial', failed: result.failed }, ...this.unfinished() });
        await this.kept({ type: 'clearPending' });
        return { kind: 'failed', saving: this.state.saving };
      }
      if (result.declined) {
        if (!wroteAnything(journal)) this.journal = null;
        this.deps.store.setState({ saving: { kind: 'idle' } });
        await this.kept({ type: 'clearPending' });
        return { kind: 'declined' };
      }
      this.journal = null;
      const collectionId = result.madeIn ?? draft.collectionId;
      this.edit({ type: 'chooseCollection', collectionId });
      const lastImport = wroteAnything(journal) ? await endedImport(journal, vault, tokens) : this.state.lastImport;
      this.edit({ type: 'clearPending' });
      await this.deps.autosave.flush();
      this.deps.store.setState((state) => ({ saving: { kind: 'idle' }, undone: null, step: 'saved', lastImport, summary: state.draft ? saveSummary(journal.before, state.draft, tokens, result, journal.madeIn, answered?.leaveOut) : null }));
      const now = [...journal.made, ...journal.changed.keys()];
      return { kind: 'imported', tokens: now.length > 0 ? now : result.library.map(({ tokenId }) => tokenId) };
    } catch (error: unknown) {
      this.deps.store.setState({ saving: { kind: 'failed', message: messageOf(error) }, ...this.unfinished() });
      const { saving } = this.state;
      await (enteredSave ? this.kept({ type: 'clearPending' }) : this.deps.autosave.flush());
      return { kind: 'failed', saving };
    }
  }

  /** The Draft as an Import writes it: of tokens alone for a book that makes nothing else, its scope kept in its file. */
  private scoped(draft: BookDraft): BookDraft { return this.tokensAlone ? { ...draft, saveScope: 'tokens' } : draft; }

  /** There is nothing but tokens to import: the build makes nothing else, or the Book was not read for its statblocks yet. */
  private get tokensAlone(): boolean { return this.deps.tokensOnly === true || !holdsReading(this.state.draft); }

  /** An Import that stopped keeps the previous one's undo record only while it has written nothing. */
  private unfinished(): Partial<Pick<ExtractionState, 'lastImport'>> { return wroteAnything(this.journal) ? { lastImport: null } : {}; }

  /**
   * Takes back exactly what the last Import did (`importUndo`) and opens the book again, whose draft is kept once more.
   * Resolves with why it could not, where it could not: the Import stays to be undone.
   */
  async undo(): Promise<string | null> {
    const { draft, lastImport } = this.state;
    if (!draft || !lastImport) return null;
    const done = await undoImport(this.deps.vault(), this.deps.atlas()?.tokens ?? null, lastImport, draft).catch((error: unknown) => {
      console.error('[Atlas Books] The import could not be undone', error);
      return messageOf(error);
    });
    if (typeof done === 'string') return done;
    const { record, gone, ...undone } = done;
    // One that began before tells of a book as it was before this undo.
    this.journal = null;
    this.edit({ type: 'recordUndone', ...record });
    this.edit({ type: 'artGone', pictures: gone });
    this.deps.store.setState({ undone, lastImport: null, step: this.workedOn, summary: null, saving: { kind: 'idle' } });
    // Once the draft that recorded them is written no more: a written draft says where its notes came from.
    await this.deps.autosave.flush();
    await this.deps.notesGone?.(undone.removed);
    return null;
  }

  /** Changes the Draft by what an Import made or is about to ask for, written at once: a crash cuts off no more than the token under way. */
  private kept(action: DraftAction): Promise<void> {
    this.edit(action);
    return this.deps.autosave.flush();
  }

  /** Where the work on the Book goes on: at its reading while only tokens were made of it, and statblocks may still be read. */
  private get workedOn(): ScanStep {
    const { draft, phase } = this.state;
    return this.deps.tokensOnly || holdsReading(draft) || phase.kind === 'read' ? 'book' : 'reading';
  }

  /** From the saved screen back to the book, to pick more. */
  reopen(): void {
    if (this.state.draft) this.deps.store.setState({ step: this.workedOn, summary: null });
  }

  flush(): Promise<void> {
    return this.deps.autosave.flush();
  }

  /** Forgets the review: it takes no change from now on, a save under way stops before its next file, then the draft file goes. The vault stays as it is. */
  async forget(): Promise<void> {
    this.closed = true;
    await this.stop();
    await this.deps.autosave.remove(this.deps.pdf.sha256);
  }

  /** Ends the book with its job: a save under way stops before its next file, what it wrote is kept in the draft, and no change is taken after. */
  async close(): Promise<void> {
    await this.stop();
    this.closed = true;
    await this.deps.autosave.flush();
  }

  private async stop(): Promise<void> {
    const { run } = this;
    run?.controller.abort();
    await run?.done;
  }
}
