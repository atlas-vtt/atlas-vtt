import { holdingRing, type TokenLibrary } from '../../atlas/atlasLibrary';
import type { TokenRing } from '../../atlas/tokenRing';
import { bytesFingerprint } from '../fingerprint';
import { currentFingerprint, ensureFolder, pacer, type NoteVault, type WriteOptions } from '../noteWriter';
import { pathIn } from '../noteNames';
import { templateFile } from './templateSave';
import type { KindTemplates } from '../kindTemplates';
import type { BookTemplate } from '../../extract/extractionState';
import { fileKey, type BookDraft, type Crop, type FileOf, type PendingToken, type SavedRecord, type WrittenFile } from './bookDraft';
import { cropKey } from './cropKey';
import { foundPending, knownIds } from './pendingTokens';
import { ART_FOLDER, PICTURE_EXTENSION, planBook, type PlannedNote, TOKEN_FOLDER, type PlanNames, type PlannedPicture, type PlannedToken, type PlannedVaultImage } from './bookPlan';
import { artDrawer, classifyPlannedToken, type CutTokenArt, type LibraryNow, type TokenPicture, type TokenRecord } from './libraryTokens';
import { ringCrop } from './ringCrop';
import type { FinishedItems } from './importList';
import { withoutGone } from './linkExisting';
import { drawInitials, type InitialsArt } from './initialsArt';
import { ensureNote, UNMADE, type WantedImage } from './noteSave';
import { PICTURE_MIN_SIDE, TOKEN_PICTURE_SIDE } from './pictures';
import { isMadeWithUser, makeWithUser } from './makeWithUser';
import { tokensByPicture } from './chosenTokens';
import { runTokenWork, type ActiveTokenWork } from './saveTokens';
import { BUILD_EXTRACTS } from '../../plugin/extracts';

/**
 * Saving a book: first the new tokens with a picture, which the user makes in Atlas's token creator where Atlas has one
 * to open (`makeWithUser`); then the book's template and those of its other kinds where one is made and a note names it,
 * every other token (into Atlas's library with a collection, else as pictures beside the notes, art from the vault and
 * of a token chosen in the library named where it is), then a note per statblock the save writes,
 * naming its template and its art. It goes on from what an earlier save made: a file or token
 * still as wanted is left, a file the draft asks otherwise for is written again where nobody changed
 * it since and a token is changed in place, and no note or token goes (`planBook`). A note the user
 * changed since keeps their changes and takes only what the draft changed (`noteSave`), and one
 * whose art could not be made keeps the picture it names. Saving twice makes nothing twice.
 */

export interface BookSaveInput {
  readonly vault: NoteVault;
  readonly draft: BookDraft;
  /** The template the notes name; `made` while its file is still to be written. `null` for an import of tokens alone, which writes no note. */
  readonly book: BookTemplate | null;
  /** The templates the notes of the book's other kinds name, by the template each was read into. */
  readonly kinds: KindTemplates;
  /** The square of a page as a PNG; `side` caps the rendered square in pixels for Atlas tokens. */
  readonly picture: (crop: Crop, side?: number) => Promise<ArrayBuffer>;
  /** The figure cut out of a square that asks for it, for a token in `ring`; `null` where none was found. */
  readonly cutOut?: CutTokenArt | undefined;
  /** A picture of the vault, by its path, as Atlas's library takes it. */
  readonly vaultPicture: (path: string) => Promise<ArrayBuffer>;
  /** Draws the initials of a token without a picture, `side` pixels wide; by the window's canvas where not given. */
  readonly initials?: (art: InitialsArt, side: number) => Promise<ArrayBuffer>;
  readonly names: PlanNames;
  readonly options: WriteOptions;
  /** Atlas's library: with it and the draft's collection, art and tokens become tokens of that collection. */
  readonly tokens: TokenLibrary | null;
  /** The library's tokens as they are now, where the save looked: a token the user deleted in Atlas is made again. */
  readonly libraryNow?: LibraryNow | null;
  /** Token ids already listed per collection while looking up `libraryNow`, reused by `knownIds` without a second `list`. */
  readonly knownByCollection?: ReadonlyMap<string, readonly string[]> | undefined;
  /** The book's name as Atlas's library shows it, which the tokens the save makes are tagged with; `null` for none. */
  readonly tag?: string | null;
  /** Hears that Atlas's token creator is about to open for the new tokens. */
  readonly onCreator?: () => void;
  /** Hears what is made as it is, so a save cut off goes on from there. */
  readonly record?: (record: SavedRecord) => void;
  /** Hears what the save came to as it ends, also where it throws. */
  readonly ended?: (finished: FinishedItems) => void;
  /** Resolves once a token about to be asked of Atlas is written down as pending (`pendingTokens`). */
  readonly pending?: (pending: { readonly collectionId: string; readonly known: readonly string[]; readonly token: PendingToken }) => Promise<void>;
  /** Resolves once a batch of tokens about to be asked of Atlas is written down as pending in one Draft write. */
  readonly pendingBatch?: ((pending: { readonly collectionId: string; readonly known: readonly string[]; readonly tokens: readonly PendingToken[] }) => Promise<void>) | undefined;
  /** Opens helper PDF workers while a batch of token pictures renders across `pagesNeeded` distinct pages. */
  readonly withPictureHelpers?: (<T>(pagesNeeded: number, use: () => Promise<T>) => Promise<T>) | undefined;
}

export interface BookSaveResult extends SavedRecord {
  readonly failed: readonly { readonly path: string; readonly reason: string }[];
  /** Notes the user changed since they were written, into which values or a picture of the draft were written. */
  readonly patched: readonly string[];
  /** Notes the user changed since they were written that hold values of theirs where the draft asks others: theirs stayed. */
  readonly conflicts: readonly string[];
  /** Notes whose picture the user changed since, which the draft asks another of: they kept theirs. */
  readonly keptPictures: readonly string[];
  /** Picture files the user changed since, which the draft asks otherwise: they stayed. */
  readonly keptFiles: readonly string[];
  /** Tokens already imported and unchanged in this save, skipped without redrawing or calling Atlas. */
  readonly unchangedTokens: number;
  /** The statblocks whose notes show a token of the library the user chose as their art. */
  readonly choseToken: readonly string[];
  /** The tokens the user was shown in Atlas's token creator and did not make. */
  readonly left: number;
  /** The user closed Atlas's token creator on all of them: nothing at all was written. */
  readonly declined: boolean;
  /** The import was stopped while the user had Atlas's token creator open: what they make there now is not heard of. */
  readonly cutOff: boolean;
  /** The collection the user made the tokens in there, where they made any. */
  readonly madeIn: string | null;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The file is there, but the user changed it since it was written: it is not written over. */
const EDITED = 'edited';

/** A square as a token wears it in `ring`: its figure alone where it is to be cut out and one is found, else as printed. */
async function cropPicture(input: BookSaveInput, ring: TokenRing | null, crop: Crop): Promise<TokenPicture> {
  const cut = crop.cut ? await input.cutOut?.(crop, ring, TOKEN_PICTURE_SIDE) : null;
  if (cut) return cut;
  // A square to be cut out was not grown for the ring yet (`ringedArt`).
  const rect = crop.cut && ring ? ringCrop(crop.rect, ring) : crop.rect;
  return { image: await input.picture({ page: crop.page, rect }, TOKEN_PICTURE_SIDE) };
}

/** Makes the picture at its path the one the draft asks for, drawn only where it must be written; `EDITED` where the user changed it since. */
async function ensurePicture(input: BookSaveInput, picture: PlannedPicture, before: WrittenFile | undefined): Promise<WrittenFile | typeof EDITED> {
  const { vault } = input;
  const made = cropKey(picture.crop);
  const now = before ? await currentFingerprint(vault, before) : null;
  if (before && now !== null) {
    if (now !== before.written) return EDITED;
    if (before.made === made) return before;
  }
  const data = (picture.crop.cut && (await input.cutOut?.(picture.crop, null, PICTURE_MIN_SIDE))?.image) ?? (await input.picture(picture.crop));
  if (before && now !== null) await vault.replaceBinary(before.path, data);
  else await vault.createBinary(picture.path, data);
  return { of: picture.of, path: picture.path, written: bytesFingerprint(data), made };
}

export async function saveBook(input: BookSaveInput): Promise<BookSaveResult> {
  const { vault } = input;
  const draft = withoutGone(input.draft);
  const tokens = input.tokens && holdingRing(input.tokens);
  const saved = new Map(draft.saved.map((file) => [fileKey(file.of), file]));
  const library = new Map(draft.library.map((token) => [fileKey(token.of), token]));
  const failed: { path: string; reason: string }[] = [];
  const patched: string[] = [];
  const conflicts: string[] = [];
  const keptPictures: string[] = [];
  const keptFiles: string[] = [];
  let unchangedTokens = 0;
  /** The notes written, and of them those left otherwise than asked: with values of the user's, or a picture that is still to go. */
  const written = new Set<string>();
  const unlike = new Set<string>();
  /** The pictures and tokens that are as asked, by `fileKey`. */
  const made = new Set<string>();
  const tell = (): void => input.record?.({ saved: [...saved.values()], library: [...library.values()] });
  if (draft !== input.draft) tell();
  const keep = (file: WrittenFile): void => {
    saved.set(fileKey(file.of), file);
    tell();
  };
  const known = new Map<string, Promise<readonly string[]>>();
  const knownFor = (collectionId: string): Promise<readonly string[]> => {
    const cached = known.get(collectionId);
    if (cached) return cached;
    const prelisted = draft.pending?.collectionId === collectionId ? undefined : input.knownByCollection?.get(collectionId);
    const ids = prelisted ? Promise.resolve(prelisted) : knownIds(tokens!, draft, collectionId);
    known.set(collectionId, ids);
    return ids;
  };
  const tokenRecord: TokenRecord = {
    keep: (token) => {
      library.set(fileKey(token.of), token);
      tell();
    },
    pending: async (token, collectionId) => {
      if (!tokens || !input.pending) return;
      await input.pending({ collectionId, known: await knownFor(collectionId), token });
    },
  };
  const recovered = new Set<string>();
  if (tokens) {
    for (const token of await foundPending(tokens, draft)) {
      recovered.add(token.tokenId);
      tokenRecord.keep(token);
    }
  }
  const plan = planBook(draft, {
    notes: vault.fileNames(draft.folder, 'md'),
    art: vault.fileNames(pathIn(draft.folder, ART_FOLDER), PICTURE_EXTENSION),
    tokens: vault.fileNames(pathIn(draft.folder, TOKEN_FOLDER), PICTURE_EXTENSION),
  }, input.names, tokens ? draft.collectionId : null, tokensByPicture(input.libraryNow ?? null, (path) => vault.exists(path)));
  // A note may name the picture of a token drawn for it.
  const arts = [...new Set([...plan.notes.flatMap((note) => (note.art ? [note.art] : [])), ...plan.tokens, ...plan.initials])];
  const pictures = arts.filter((art): art is PlannedPicture => art.place === 'file');
  const planned = arts.filter((art): art is PlannedToken => art.place === 'library');
  const inVault = arts.filter((art): art is PlannedVaultImage => art.place === 'vault');
  // What a note names as its art: the picture's path, the file Atlas keeps the token's picture in, or the vault's picture.
  const images = new Map<string, string>(inVault.map((image) => [fileKey(image.of), image.path]));
  const workTokens: ActiveTokenWork[] = [];
  if (tokens) {
    let marked = false;
    for (const token of planned) {
      const before = library.get(fileKey(token.of));
      const now = before && recovered.has(before.tokenId) ? null : input.libraryNow ?? null;
      const classified = classifyPlannedToken(tokens, token, before, now, input.tag ?? null, (path) => vault.exists(path));
      if (classified.kind === 'unchanged') {
        if (classified.token !== before) {
          library.set(fileKey(token.of), classified.token);
          marked = true;
        }
        images.set(fileKey(token.of), classified.token.imagePath);
        made.add(fileKey(token.of));
        unchangedTokens++;
      } else if (classified.kind === 'mark-tagged') {
        library.set(fileKey(token.of), classified.token);
        images.set(fileKey(token.of), classified.token.imagePath);
        made.add(fileKey(token.of));
        marked = true;
        unchangedTokens++;
      } else if (classified.kind === 'update' || !token.linkOnly) workTokens.push(classified);
    }
    if (marked) tell();
  }

  /** Gives the token a note shows that note, once it is written, where the token has none; one Atlas refuses waits for the next import with its statblock. */
  async function linkChosen({ id, path, art }: PlannedNote): Promise<void> {
    if (!tokens || art?.place !== 'vault' || !art.token?.link) return;
    try {
      await tokens.update(art.token.id, { statblockPath: saved.get(fileKey({ kind: 'note', id }))?.path ?? path });
    } catch (error: unknown) {
      unlike.add(id);
      throw error;
    }
  }

  try {
    return await writePlan();
  } finally {
    const asAsked = (note: PlannedNote): boolean => (note.art === null || note.art.place === 'vault' || made.has(fileKey(note.art.of))) && plan.initials.every(({ of }) => of.id !== note.id || made.has(fileKey(of)));
    const notes = plan.notes.filter(({ id }) => written.has(id));
    const finished = notes.filter((note) => !unlike.has(note.id) && asAsked(note)).map(({ id }) => id);
    input.ended?.({
      statblocks: finished,
      tokens: plan.tokens.flatMap(({ of }) => (of.kind === 'token' && made.has(fileKey(of)) ? [of.id] : [])),
      begun: notes.flatMap(({ id }) => (finished.includes(id) ? [] : [id])),
    });
  }

  async function writePlan(): Promise<BookSaveResult> {
    const total = pictures.length + workTokens.length + plan.notes.length;
    let done = 0;
    const turn = pacer(input.options);
    const stopped = (): boolean => input.options.signal?.aborted ?? false;
    if (total > 0 && !stopped()) input.options.onProgress?.(0, total);
    const advance = async (): Promise<void> => {
      input.options.onProgress?.(++done, total);
      await turn();
    };
    const step = async (label: string, work: () => Promise<void>): Promise<void> => {
      if (stopped()) return;
      try {
        await work();
      } catch (error: unknown) {
        failed.push({ path: label, reason: messageOf(error) });
      }
      await advance();
    };

    const artPicture = artDrawer((crop) => cropPicture(input, tokens?.ring() ?? null, crop), input.vaultPicture, (art) => (input.initials ?? drawInitials)(art, TOKEN_PICTURE_SIDE));
    const onFailed = (name: string, error: unknown): void => { failed.push({ path: name, reason: messageOf(error) }); };
    let left = 0;
    let cutOff = false;
    let madeIn: string | null = null;
    const result = (declined = false): BookSaveResult => ({ saved: [...saved.values()], library: [...library.values()], failed, patched, conflicts, keptPictures, keptFiles, unchangedTokens, choseToken: plan.notes.flatMap(({ id, art }) => (art?.place === 'vault' && art.token ? [id] : [])), left, declined, cutOff, madeIn });
    // Before anything is written: closed without making a token, Atlas's token creator cancels the import.
    const withUser = tokens?.makeWithUser ? workTokens.filter(isMadeWithUser) : [];
    const [first] = withUser;
    const ask = tokens?.makeWithUser;
    if (tokens && ask && first && !stopped()) {
      const { collectionId } = first.planned;
      const answer = await makeWithUser({
        tokens, ask, work: withUser, collectionId, artPicture, withPictureHelpers: input.withPictureHelpers, tag: input.tag ?? null, signal: input.options.signal, onFailed, onStep: advance, onOpen: input.onCreator,
        pending: async (work) => input.pendingBatch?.({ collectionId, known: await knownFor(collectionId), tokens: work.map(({ planned, targetMade, key }) => ({ of: planned.of, made: targetMade, key })) }),
      });
      for (const token of answer.made) {
        library.set(fileKey(token.of), token);
        images.set(fileKey(token.of), token.imagePath);
        made.add(fileKey(token.of));
      }
      [left, cutOff, madeIn] = [answer.left, answer.cutOff, answer.collectionId];
      if (answer.made.length > 0) tell();
      if (stopped() || (answer.made.length === 0 && left > 0)) return result(!stopped());
    }

    const { book } = input;
    const named = new Map<string | null, string>();
    // A build that extracts no statblocks writes tokens alone: no template and no note.
    if (BUILD_EXTRACTS) {
      // A book read by its own print has a template a kind, the first of them for a statblock nothing was read in.
      const first = book?.own ? book.template.id : null;
      for (const [kind, template] of [...(book && !book.own ? [[null, book] as const] : []), ...Object.entries(input.kinds)]) {
        const of: FileOf = kind === null ? { kind: 'template' } : { kind: 'template', for: kind };
        const file = await templateFile(vault, template, of, saved.get(fileKey(of)), plan.notes.some((note) => (note.templateId ?? first) === kind));
        if (file) keep(file);
        named.set(kind, file?.templateId ?? template.template.id);
      }
    }

    // The folder of the notes, and of the pictures beside them, only where they are written: tokens put into Atlas's library need none.
    if (plan.notes.length > 0) await ensureFolder(vault, draft.folder);
    if (plan.notes.some((note) => note.art?.place === 'file')) await ensureFolder(vault, pathIn(draft.folder, ART_FOLDER));
    if (plan.tokens.some((token) => token.place === 'file')) await ensureFolder(vault, pathIn(draft.folder, TOKEN_FOLDER));

    for (const picture of pictures) {
      await step(picture.path, async () => {
        const before = saved.get(fileKey(picture.of));
        const file = await ensurePicture(input, picture, before);
        if (file === before && picture.of.kind === 'token') unchangedTokens++;
        if (file === EDITED) keptFiles.push(picture.path);
        else {
          keep(file);
          made.add(fileKey(picture.of));
        }
        images.set(fileKey(picture.of), picture.path);
      });
    }
    if (tokens) {
      // The other new tokens go where the user put these.
      const others = withUser.length > 0 ? workTokens.filter((item) => !isMadeWithUser(item)) : workTokens;
      const into = madeIn;
      await runTokenWork({
        tokens, work: into === null ? others : others.map((item) => (item.kind === 'create' ? { ...item, planned: { ...item.planned, collectionId: into } } : item)), artPicture, library, tell,
        pending: (token, collectionId) => tokenRecord.pending(token, collectionId),
        pendingBatch: input.pendingBatch ? async (batch, collectionId) => input.pendingBatch!({ collectionId, known: await knownFor(collectionId), tokens: batch }) : undefined,
        withPictureHelpers: input.withPictureHelpers, tag: input.tag ?? null, stopped, signal: input.options.signal,
        onDone: (token) => {
          images.set(fileKey(token.of), token.imagePath);
          made.add(fileKey(token.of));
        },
        onFailed,
        onStep: advance,
      });
    }
    const noteTemplate = (templateId: string | null): string => {
      const id = named.get(templateId) ?? templateId ?? book?.template.id;
      if (id === undefined) throw new Error('A note is written only with a template.');
      return id;
    };
    if (BUILD_EXTRACTS) {
      for (const note of plan.notes) {
        // A note names its art once the picture or token is there; until then it keeps the picture it names.
        const wanted: WantedImage = note.art ? images.get(fileKey(note.art.of)) ?? UNMADE : null;
        await step(note.path, async () => {
          const outcome = await ensureNote(vault, note, noteTemplate(note.templateId), wanted, saved.get(fileKey({ kind: 'note', id: note.id })));
          if (outcome.file) keep(outcome.file);
          written.add(note.id);
          if (outcome.patched) patched.push(note.path);
          if (outcome.conflicts) conflicts.push(note.path);
          if (outcome.keptPicture) keptPictures.push(note.path);
          if (outcome.conflicts || outcome.keptPicture) unlike.add(note.id);
          if (!outcome.keptPicture) await linkChosen(note);
        });
      }
    }
    // A picture no longer asked for goes only once everything asked for is there: a note that failed may still name it.
    // Nor while the user left tokens out: a note keeps the picture it names until its token is there.
    if (stopped() || failed.length > 0 || left > 0) return result();
    for (const file of plan.stale) {
      try {
        if ((await currentFingerprint(vault, file)) === file.written) await vault.trash(file.path);
        saved.delete(fileKey(file.of));
        tell();
      } catch (error: unknown) {
        failed.push({ path: file.path, reason: messageOf(error) });
        if (file.of.kind === 'art') unlike.add(file.of.id);
      }
    }
    return result();
  }
}
