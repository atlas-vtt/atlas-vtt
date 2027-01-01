import type { TokenChange, TokenLibrary } from '../../atlas/atlasLibrary';
import { bytesFingerprint, textFingerprint } from '../fingerprint';
import type { NoteVault } from '../noteWriter';
import type { Imported, SavedRecord } from './bookDraft';

/**
 * What one Import does to the vault and to Atlas's library, written down as it happens, so Undo
 * import takes back what that Import made (`importUndo`): every file it touched as it was before the
 * Import first touched it, and how it was written; the tokens it made; the tokens it changed, which
 * stay as they are; and the tokens it took out, which Atlas cannot give back. A save that stops or
 * fails partway and is pressed again goes on in the same journal.
 */

/** A file as it was: its text or its bytes. */
export type FileContent = { readonly text: string } | { readonly bytes: ArrayBuffer };

export interface JournalFile {
  readonly path: string;
  /** The file before the Import; `null`: it was not there. */
  readonly before: FileContent | null;
  /** Whether the Import last wrote it as bytes (a picture). */
  readonly binary: boolean;
  /** Its fingerprint as the Import last left it, so what the user changes in it since is told, also while the Import goes on; `null`: taken out. */
  readonly after: string | null;
}

/** What the draft recorded of earlier saves before the Import, which Undo import gives back. */
export interface RecordBefore extends SavedRecord {
  readonly imported: Imported;
}

/** `change` as the journal remembers it: that it brought a picture, not the picture, which would stay in memory until the next import. */
function withoutBytes({ whole: _whole, ...change }: TokenChange): TokenChange {
  return change.image ? { ...change, image: new ArrayBuffer(0) } : change;
}

export class ImportJournal {
  private readonly touched = new Map<string, JournalFile>();
  /** Tokens the Import made. */
  readonly made: string[] = [];
  /** The collection each token the Import made was made in, by its id. */
  readonly madeIn = new Map<string, string>();
  /** Tokens made before the Import that it changed, each with the change it handed Atlas; its undo leaves them as they are. */
  readonly changed = new Map<string, TokenChange>();
  /** Tokens the Import took out of the library. */
  readonly removed: string[] = [];

  constructor(readonly before: RecordBefore) {}

  get files(): readonly JournalFile[] {
    return [...this.touched.values()];
  }

  /** What is written down of a file that still is as the Import left it. One the user changed since, before the Import was pressed again, is from then on as they left it: an undo goes back to that. */
  private async untouchedSince(vault: NoteVault, path: string): Promise<JournalFile | undefined> {
    const known = this.touched.get(path);
    return known && (await fingerprintNow(vault, known)) === known.after ? known : undefined;
  }

  /** `vault`, writing down each file as it was before the Import first changed it, once a write to it succeeded. */
  vault(vault: NoteVault): NoteVault {
    const written = async (path: string, binary: boolean, read: () => Promise<FileContent | null>, write: () => Promise<void>): Promise<void> => {
      const known = await this.untouchedSince(vault, path);
      const before = known ? known.before : await read();
      await write();
      this.touched.set(path, { path, before, binary, after: await fingerprintNow(vault, { path, binary }) });
    };
    const text = async (path: string): Promise<FileContent | null> => {
      const value = await vault.read(path);
      return value === null ? null : { text: value };
    };
    const bytes = async (path: string): Promise<FileContent | null> => {
      const value = await vault.readBinary(path);
      return value === null ? null : { bytes: value };
    };
    const either = async (path: string): Promise<FileContent | null> => (await bytes(path)) ?? (await text(path));
    return {
      exists: (path) => vault.exists(path),
      createFolder: (path) => vault.createFolder(path),
      fileNames: (folder, extension) => vault.fileNames(folder, extension),
      folderNames: (folder) => vault.folderNames(folder),
      read: (path) => vault.read(path),
      readBinary: (path) => vault.readBinary(path),
      create: (path, value) => written(path, false, () => text(path), () => vault.create(path, value)),
      createBinary: (path, data) => written(path, true, () => bytes(path), () => vault.createBinary(path, data)),
      replace: (path, value) => written(path, false, () => text(path), () => vault.replace(path, value)),
      replaceBinary: (path, data) => written(path, true, () => bytes(path), () => vault.replaceBinary(path, data)),
      patchProperties: (path, set, remove) => written(path, false, () => text(path), () => vault.patchProperties(path, set, remove)),
      trash: async (path) => {
        const known = await this.untouchedSince(vault, path);
        const before = known ? known.before : await either(path);
        await vault.trash(path);
        this.touched.set(path, { path, before, binary: known?.binary ?? (before !== null && 'bytes' in before), after: null });
      },
    };
  }

  /** `tokens`, writing down what the Import makes, changes and takes out. */
  tokens(tokens: TokenLibrary | null): TokenLibrary | null {
    if (!tokens) return null;
    const { makeWithUser } = tokens;
    return {
      ...(makeWithUser ? {
        makeWithUser: async (asked, collectionId) => {
          const answers = await makeWithUser(asked, collectionId);
          for (const token of answers) {
            if (!token) continue;
            this.made.push(token.id);
            this.madeIn.set(token.id, token.collectionId);
          }
          return answers;
        },
      } : {}),
      collections: () => tokens.collections(),
      defaultCollection: () => tokens.defaultCollection(),
      newCollection: () => tokens.newCollection(),
      list: (collectionId) => tokens.list(collectionId),
      ring: () => tokens.ring(),
      create: async (token) => {
        const created = await tokens.create(token);
        this.made.push(created.id);
        this.madeIn.set(created.id, token.collectionId);
        return created;
      },
      update: async (id, change) => {
        const updated = await tokens.update(id, change);
        if (updated && !this.made.includes(id)) this.changed.set(id, { ...this.changed.get(id), ...withoutBytes(change) });
        return updated;
      },
      remove: async (ids) => {
        await tokens.remove(ids);
        this.removed.push(...ids);
      },
    };
  }
}

/** Whether the Import wrote anything so far. */
export function wroteAnything(journal: ImportJournal | null): boolean {
  return journal !== null && (journal.files.length > 0 || journal.made.length > 0 || journal.changed.size > 0 || journal.removed.length > 0);
}

/** The fingerprint of the file as it is now, read as it was written; `null` where it is gone. */
export async function fingerprintNow(vault: NoteVault, file: Pick<JournalFile, 'path' | 'binary'>): Promise<string | null> {
  if (file.binary) {
    const data = await vault.readBinary(file.path);
    return data ? bytesFingerprint(data) : null;
  }
  const text = await vault.read(file.path);
  return text === null ? null : textFingerprint(text);
}
