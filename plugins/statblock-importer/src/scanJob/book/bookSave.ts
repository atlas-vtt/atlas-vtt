import { holdingRing, type TokenLibrary } from '../../atlas/atlasLibrary';
import { bytesFingerprint, textFingerprint } from '../fingerprint';
import { currentFingerprint, ensureFolder, pacer, type NoteVault, type WriteOptions } from '../noteWriter';
import { pathIn } from '../noteNames';
import { templateFileText } from '../templateDraft';
import type { KindTemplates } from '../kindTemplates';
import { TEMPLATE_EXTENSION, TEMPLATE_FOLDER, writeTemplateFile } from '../../atlas/vaultTemplates';
import { withNewFields } from '../../ownSchema/ownTemplates';
import type { BookTemplate } from '../../extract/extractionState';
import { fileKey, type BookDraft, type Crop, type FileOf, type LibraryToken, type PendingToken, type SavedRecord, type WrittenFile } from './bookDraft';
import { foundPending, knownIds } from './pendingTokens';
import { ART_FOLDER, cropKey, PICTURE_EXTENSION, planBook, PRINT_FOLDER, TOKEN_FOLDER, type PlannedNote, type PlanNames, type PlannedChosenToken, type PlannedPicture, type PlannedToken, type PlannedVaultImage } from './bookPlan';
import { artDrawer, classifyPlannedToken, isChosenUnchanged, linkChosenToken, type LibraryNow, type TokenRecord } from './libraryTokens';
import { ensureNote, UNMADE, type WantedImage } from './noteSave';
import { TOKEN_PICTURE_SIDE } from './pictures';
import { runTokenWork, type ActiveTokenWork } from './saveTokens';
import { BUILD_EXTRACTS } from '../../plugin/extracts';

/**
 * Saving a book: the book's template and those of its other kinds where one is made and a note names it, every token (into Atlas's
 * library with a collection, else as pictures beside the notes, art from the vault named where it
 * is, a token chosen from the library used as it is), then a note per statblock the save writes,
 * naming its template and its art. It goes on from what an earlier save made: a file or token
 * still as wanted is left, a file the draft asks otherwise for is written again where nobody changed
 * it since and a token is changed in place, and what is no longer asked for goes. A note the user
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
  /** The parts of a printed statblock as one picture, in reading order. */
  readonly print?: (parts: readonly Crop[]) => Promise<ArrayBuffer>;
  /** A picture of the vault, by its path, as Atlas's library takes it. */
  readonly vaultPicture: (path: string) => Promise<ArrayBuffer>;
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
  /** Hears what is made as it is, so a save cut off goes on from there. */
  readonly record?: (record: SavedRecord) => void;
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
  /** Tokens already imported and unchanged in this save, skipped without redrawing or calling Atlas. */
  readonly unchangedTokens: number;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The file of a template made of the book itself, brought to what the book is read as now: one the user changed in Atlas keeps their changes and takes the fields it lacks. */
async function templateNow(vault: NoteVault, { template }: BookTemplate, saved: WrittenFile): Promise<WrittenFile> {
  const text = templateFileText(template.raw);
  const now = saved.made === textFingerprint(text) ? null : await vault.read(saved.path);
  if (now === null) return saved;
  const next = textFingerprint(now) === saved.written ? text : withNewFields(now, template.template);
  if (next === null || next === now) return saved;
  await vault.replace(saved.path, next);
  return { ...saved, made: textFingerprint(text), written: next === text ? textFingerprint(text) : saved.written };
}

/** A template file the notes name (`of`): one an earlier save wrote, else written now where it is made and `named` by a note. */
async function templateFile(vault: NoteVault, { template, made, own }: BookTemplate, of: FileOf, saved: WrittenFile | undefined, named: boolean): Promise<WrittenFile | null> {
  if (saved?.templateId) return own && named ? templateNow(vault, { template, made }, saved) : saved;
  if (!made || !named) return null;
  const text = templateFileText(template.raw);
  await writeTemplateFile(vault, template.name, text);
  const path = pathIn(TEMPLATE_FOLDER, `${template.name}.${TEMPLATE_EXTENSION}`);
  return { of, path, written: textFingerprint(text), made: textFingerprint(text), templateId: template.id };
}

/** The file is there, but the user changed it since it was written: it is not written over. */
const EDITED = 'edited';

/** Makes the picture at its path the one the draft asks for, drawn only where it must be written; `EDITED` where the user changed it since. */
async function ensurePicture({ vault }: Pick<BookSaveInput, 'vault'>, picture: Pick<PlannedPicture, 'of' | 'path'>, made: string, draw: () => Promise<ArrayBuffer>, before: WrittenFile | undefined): Promise<WrittenFile | typeof EDITED> {
  const now = before ? await currentFingerprint(vault, before) : null;
  if (before && now !== null) {
    if (now !== before.written) return EDITED;
    if (before.made === made) return before;
  }
  const data = await draw();
  if (before && now !== null) await vault.replaceBinary(before.path, data);
  else await vault.createBinary(picture.path, data);
  return { of: picture.of, path: picture.path, written: bytesFingerprint(data), made };
}

export async function saveBook(input: BookSaveInput): Promise<BookSaveResult> {
  const { vault, draft } = input;
  const tokens = input.tokens && holdingRing(input.tokens);
  const saved = new Map(draft.saved.map((file) => [fileKey(file.of), file]));
  const library = new Map(draft.library.map((token) => [fileKey(token.of), token]));
  const failed: { path: string; reason: string }[] = [];
  const patched: string[] = [];
  const conflicts: string[] = [];
  const keptPictures: string[] = [];
  let unchangedTokens = 0;
  const tell = (): void => input.record?.({ saved: [...saved.values()], library: [...library.values()] });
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
    forget: (token) => {
      library.delete(fileKey(token.of));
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
  }, input.names, tokens ? draft.collectionId : null);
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

  const arts = [...plan.notes.flatMap((note) => (note.art ? [note.art] : [])), ...plan.tokens];
  const pictures = arts.filter((art): art is PlannedPicture => art.place === 'file');
  const planned = arts.filter((art): art is PlannedToken => art.place === 'library');
  const chosen = arts.filter((art): art is PlannedChosenToken => art.place === 'chosen');
  const inVault = arts.filter((art): art is PlannedVaultImage => art.place === 'vault');
  // The folder of the notes, and of the pictures beside them, only where they are written: tokens put into Atlas's library need none.
  if (plan.notes.length > 0) await ensureFolder(vault, draft.folder);
  if (plan.notes.some((note) => note.art?.place === 'file')) await ensureFolder(vault, pathIn(draft.folder, ART_FOLDER));
  if (plan.tokens.some((token) => token.place === 'file')) await ensureFolder(vault, pathIn(draft.folder, TOKEN_FOLDER));

  // What a note names as its art: the picture's path, the file Atlas keeps the token's picture in, or the vault's picture.
  const images = new Map<string, string>(inVault.map((image) => [fileKey(image.of), image.path]));
  const workTokens: ActiveTokenWork[] = [];
  const workChosen: PlannedChosenToken[] = [];
  if (tokens) {
    let marked = false;
    for (const token of planned) {
      const before = library.get(fileKey(token.of));
      const now = before && recovered.has(before.tokenId) ? null : input.libraryNow ?? null;
      const classified = classifyPlannedToken(tokens, token, before, now, input.tag ?? null);
      if (classified.kind === 'unchanged') {
        images.set(fileKey(token.of), classified.token.imagePath);
        unchangedTokens++;
      } else if (classified.kind === 'mark-tagged') {
        library.set(fileKey(token.of), classified.token);
        images.set(fileKey(token.of), classified.token.imagePath);
        marked = true;
        unchangedTokens++;
      } else workTokens.push(classified);
    }
    if (marked) tell();
    for (const token of chosen) {
      const before = library.get(fileKey(token.of));
      if (isChosenUnchanged(token, before)) { images.set(fileKey(token.of), before!.imagePath); unchangedTokens++; }
      else workChosen.push(token);
    }
  }

  const total = pictures.length + workTokens.length + workChosen.length + plan.notes.length;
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

  for (const picture of pictures) {
    await step(picture.path, async () => {
      const before = saved.get(fileKey(picture.of));
      const file = await ensurePicture(input, picture, cropKey(picture.crop), () => input.picture(picture.crop), before);
      if (file === before && picture.of.kind === 'token') unchangedTokens++;
      if (file !== EDITED) keep(file);
      images.set(fileKey(picture.of), picture.path);
    });
  }
  if (tokens) {
    const artPicture = artDrawer((crop) => input.picture(crop, TOKEN_PICTURE_SIDE), input.vaultPicture);
    await runTokenWork({
      tokens, work: workTokens, artPicture, library, tell,
      pending: (token, collectionId) => tokenRecord.pending(token, collectionId),
      pendingBatch: input.pendingBatch ? async (batch, collectionId) => input.pendingBatch!({ collectionId, known: await knownFor(collectionId), tokens: batch }) : undefined,
      withPictureHelpers: input.withPictureHelpers, tag: input.tag ?? null, stopped, signal: input.options.signal,
      onDone: (made) => images.set(fileKey(made.of), made.imagePath),
      onFailed: (name, error) => failed.push({ path: name, reason: messageOf(error) }),
      onStep: advance,
    });
    for (const token of workChosen) {
      await step(token.name, async () => {
        const made = await linkChosenToken(tokens, token, library.get(fileKey(token.of)), tokenRecord);
        images.set(fileKey(token.of), made.imagePath);
      });
    }
  }
  const noteTemplate = (templateId: string | null): string => {
    const id = named.get(templateId) ?? templateId ?? book?.template.id;
    if (id === undefined) throw new Error('A note is written only with a template.');
    return id;
  };
  const makePrint = async ({ print }: PlannedNote): Promise<void> => {
    const draw = input.print;
    if (!print || !draw) return;
    await ensureFolder(vault, pathIn(draft.folder, PRINT_FOLDER));
    const file = await ensurePicture(input, print, print.parts.map(cropKey).join(';'), () => draw(print.parts), saved.get(fileKey(print.of)));
    if (file !== EDITED) keep(file);
  };
  if (BUILD_EXTRACTS) {
    for (const note of plan.notes) {
      // A note names its art once the picture or token is there; until then it keeps the picture it names.
      const wanted: WantedImage = note.art ? images.get(fileKey(note.art.of)) ?? UNMADE : null;
      await step(note.path, async () => {
        const outcome = await ensureNote(vault, note, noteTemplate(note.templateId), wanted, saved.get(fileKey({ kind: 'note', id: note.id })), () => makePrint(note));
        if (outcome.file) keep(outcome.file);
        if (outcome.patched) patched.push(note.path);
        if (outcome.conflicts) conflicts.push(note.path);
        if (outcome.keptPicture) keptPictures.push(note.path);
      });
    }
  }
  const result = (): BookSaveResult => ({ saved: [...saved.values()], library: [...library.values()], failed, patched, conflicts, keptPictures, unchangedTokens });
  // What is no longer asked for goes only once everything asked for is there: a note that failed may still name a picture the plan lets go.
  if (stopped() || failed.length > 0) return result();
  for (const file of plan.stale) {
    try {
      if ((await currentFingerprint(vault, file)) === file.written) await vault.trash(file.path);
      saved.delete(fileKey(file.of));
      tell();
    } catch (error: unknown) {
      failed.push({ path: file.path, reason: messageOf(error) });
    }
  }
  if (tokens) await removeTokens(tokens, plan.staleTokens, tokenRecord, failed);
  for (const token of plan.letGo) tokenRecord.forget(token);
  return result();
}

/** Takes the tokens the draft no longer asks for out of the library, all at once; ones that would not go stay recorded. */
async function removeTokens(tokens: TokenLibrary, stale: readonly LibraryToken[], record: TokenRecord, failed: { path: string; reason: string }[]): Promise<void> {
  if (stale.length === 0) return;
  try {
    await tokens.remove(stale.map((token) => token.tokenId));
    for (const token of stale) record.forget(token);
  } catch (error: unknown) {
    failed.push(...stale.map((token) => ({ path: token.imagePath, reason: messageOf(error) })));
  }
}
