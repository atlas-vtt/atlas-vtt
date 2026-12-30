import type { TokenChange, TokenLibrary } from '../../atlas/atlasLibrary';
import type { NoteVault, UndoResult } from '../noteWriter';
import { fileKey, type LibraryToken, type SavedRecord } from './bookDraft';
import { itemKey } from './importList';
import { libraryNow, type LibraryNow } from './libraryTokens';
import { stampsIn, stampsOfMade, type TokenStamps } from './tokenStamps';
import { fingerprintNow, type ImportJournal, type JournalFile, type RecordBefore } from './importJournal';

/**
 * Undo import: takes back what one Import made. A file it made goes to the trash, a file it wrote over
 * or took away is put back as it was, and the tokens it made leave Atlas's library; a file changed
 * since the Import stays as it is, and so do a token it made that the user changed in Atlas since (`tokenStamps`) and one it only changed, which the user may
 * have changed in Atlas since: the book keeps its tie to it and its record of what it last handed
 * over. One of the user's own that a statblock showed (`chosenTokens`) is freed of the note that goes. The book's template stays, since notes made since may name it. What the draft recorded goes
 * back to what it recorded before the Import, but for the template, the tokens it changed, and tokens
 * Atlas could not take out.
 */

export interface ImportUndo {
  readonly files: readonly JournalFile[];
  readonly made: readonly string[];
  /** The tokens it made as they stood when it ended; one that is not told of cannot be shown to be as it was, and stays. */
  readonly stamps: TokenStamps;
  /** Tokens made before the Import that it changed, each with the change it handed Atlas: they stay as they are. */
  readonly changed: ReadonlyMap<string, TokenChange>;
  readonly removed: readonly string[];
  readonly before: RecordBefore;
}

/** The journal of an Import that has ended, with its tokens as they stand now. */
export async function endedImport(journal: ImportJournal, vault: NoteVault, tokens: TokenLibrary | null): Promise<ImportUndo> {
  const stamps = tokens ? await stampsOfMade(vault, tokens, journal.madeIn).catch((error: unknown): TokenStamps => {
    console.error('[Atlas Books] The tokens of the import could not be looked at', error);
    return new Map();
  }) : new Map<string, string>();
  return { stamps, files: journal.files, made: [...journal.made], changed: new Map(journal.changed), removed: [...journal.removed], before: journal.before };
}

/** What Undo import will do, for the user to confirm: `tokens` leave Atlas's library, `changedTokens` stay as they are. */
export interface UndoPreview {
  readonly notes: number;
  readonly pictures: number;
  readonly restored: number;
  readonly tokens: number;
  readonly changedTokens: number;
}

/** The tokens of the user's own it only linked to a note it made, each with that note. */
function lent({ changed, made, files }: ImportUndo, library: readonly LibraryToken[]): ReadonlyMap<string, string> {
  const ours = new Set([...made, ...library.map(({ tokenId }) => tokenId)]);
  const notes = new Set(files.filter(({ before }) => before === null).map(({ path }) => path));
  return new Map([...changed].flatMap(([id, { statblockPath }]) => (statblockPath && !ours.has(id) && notes.has(statblockPath) ? [[id, statblockPath] as const] : [])));
}

export function undoPreview(undo: ImportUndo, { saved, library }: SavedRecord): UndoPreview {
  const freed = lent(undo, library);
  const kinds = new Map(saved.map((file) => [file.path, file.of.kind]));
  const made = undo.files.filter((file) => file.before === null && kinds.get(file.path) !== 'template');
  return {
    notes: made.filter((file) => kinds.get(file.path) === 'note').length,
    pictures: made.filter((file) => kinds.get(file.path) === 'art' || kinds.get(file.path) === 'token').length,
    restored: undo.files.filter((file) => file.before !== null).length,
    tokens: undo.made.length,
    changedTokens: [...undo.changed].filter(([id, change]) => Object.keys(change).length > 0 && !undo.made.includes(id) && !freed.has(id)).length,
  };
}

async function putBack(vault: NoteVault, file: JournalFile, there: boolean): Promise<void> {
  const { before, path } = file;
  if (!before) await vault.trash(path);
  else if ('text' in before) await (there ? vault.replace(path, before.text) : vault.create(path, before.text));
  else await (there ? vault.replaceBinary(path, before.bytes) : vault.createBinary(path, before.bytes));
}

/** Takes the links to notes that are `gone` away again; one an older Atlas cannot take away stays, and counts as changed. */
async function freeLent(tokens: TokenLibrary | null, atlas: LibraryNow | null, links: ReadonlyMap<string, string>, gone: ReadonlySet<string>): Promise<ReadonlySet<string>> {
  const freed = new Set<string>();
  for (const [id, note] of links) {
    // Given another note since, or none, it is as the user wants it.
    if (!tokens || !gone.has(note) || atlas?.get(id)?.statblockPath !== note) continue;
    try {
      await tokens.update(id, { statblockPath: null });
      freed.add(id);
    } catch (error: unknown) {
      console.error('[Atlas Books] A token could not be freed of a note that is gone', error);
    }
  }
  return freed;
}

export interface UndoneImport extends UndoResult {
  readonly tokens: number;
  /** Tokens it changed, which stay as they are. */
  readonly changed: number;
  /** Files that could not be put back, which stay as the Import left them. */
  readonly failed: readonly string[];
  readonly record: RecordBefore;
  /** The pictures that are no more, its tokens' too, which the draft may still have as the art of a statblock. */
  readonly gone: readonly string[];
}

/**
 * Takes back `undo`; `now` is what the draft records now. The tokens it made, but those the user changed since, leave Atlas first, in one call: where
 * Atlas refuses, it rejects before anything was taken back, and the Import stays to be undone. A file that cannot be
 * put back after that is told, and the rest are put back.
 */
export async function undoImport(vault: NoteVault, tokens: TokenLibrary | null, undo: ImportUndo, now: RecordBefore): Promise<UndoneImport> {
  const atlas = tokens && undo.made.length + undo.changed.size > 0 ? await libraryNow(tokens) : null;
  const stamps = atlas ? await stampsIn(vault, atlas, undo.made) : new Map<string, string>();
  // One the user changed in Atlas since is theirs.
  const theirs = new Set([...stamps].flatMap(([id, stamp]) => (undo.stamps.get(id) === stamp ? [] : [id])));
  const goes = undo.made.filter((id) => !theirs.has(id));
  if (tokens && goes.length > 0) await tokens.remove(goes);
  const takenOut = new Set(tokens ? goes : []);
  const template = now.saved.filter((file) => file.of.kind === 'template');
  const templatePaths = new Set(template.map((file) => file.path));
  const removed: string[] = [];
  const restored: string[] = [];
  const kept: string[] = [];
  const failed: string[] = [];
  for (const file of [...undo.files].reverse()) {
    if (templatePaths.has(file.path)) continue;
    const current = await fingerprintNow(vault, file);
    if (current !== file.after) kept.push(file.path);
    else if (file.before !== null || current !== null) {
      try {
        await putBack(vault, file, current !== null);
        (file.before === null ? removed : restored).push(file.path);
      } catch (error: unknown) {
        console.error('[Atlas Books] A file of the import could not be put back', error);
        failed.push(file.path);
      }
    }
  }
  const freed = await freeLent(tokens, atlas, lent(undo, now.library), new Set(removed));
  const changed = new Set([...undo.changed.keys()].filter((id) => !undo.made.includes(id) && !freed.has(id)));
  // A token the Import changed stays so in Atlas, and keeps the record of what it was handed.
  const asLeft = now.library.filter((token) => changed.has(token.tokenId));
  const leftIds = new Set(asLeft.map((token) => token.tokenId));
  const gone = new Set([...undo.removed, ...takenOut]);
  const stillMade = now.library.filter((token) => undo.made.includes(token.tokenId) && !takenOut.has(token.tokenId));
  // One the Import made in the place of another found that one gone from Atlas.
  const replaced = new Set(now.library.filter((token) => undo.made.includes(token.tokenId)).map(({ of }) => fileKey(of)));
  const library: LibraryToken[] = [...undo.before.library.filter((token) => !gone.has(token.tokenId) && !leftIds.has(token.tokenId) && !replaced.has(fileKey(token.of))), ...asLeft, ...stillMade];
  // A token that stays as the Import made or changed it stays imported so. One that is gone waits, and so does a
  // statblock whose note is not again what it was then, or whose art token is not.
  const stays = new Set([...asLeft, ...stillMade].flatMap(({ of }) => (of.kind === 'token' ? [itemKey('token', of.id)] : [])));
  const keptNotes = new Set([...kept, ...failed]);
  const unlike = new Set([
    ...[...replaced].map((key) => key.replace(/^art:/, 'statblock:')),
    ...asLeft.flatMap(({ of }) => (of.kind === 'art' ? [itemKey('statblock', of.id)] : [])),
    ...now.saved.flatMap((file) => (file.of.kind === 'note' && keptNotes.has(file.path) ? [itemKey('statblock', file.of.id)] : [])),
  ]);
  const imported = Object.fromEntries([
    ...Object.entries(undo.before.imported).filter(([key]) => !unlike.has(key)),
    ...Object.entries(now.imported).filter(([key]) => stays.has(key)),
  ]);
  const keys = new Set(undo.before.saved.map((file) => fileKey(file.of)));
  const saved = [...undo.before.saved, ...template.filter((file) => !keys.has(fileKey(file.of)))];
  const pictures = [...removed, ...now.library.flatMap((token) => (takenOut.has(token.tokenId) ? [token.imagePath] : []))];
  return { gone: pictures, removed, restored, kept, tokens: takenOut.size, changed: changed.size + theirs.size, failed, record: { saved, library, imported } };
}
