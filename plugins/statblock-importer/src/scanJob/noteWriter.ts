import { TFile, TFolder, type App } from 'obsidian';
import type { WrittenFile } from './book/bookDraft';
import { bytesFingerprint, textFingerprint } from './fingerprint';
import { folderPath, nameKey, pathIn, safeNoteName } from './noteNames';
import type { NoteProperties } from './noteText';

/**
 * What a book's save writes into the vault: notes and pictures, each remembered with its path and a
 * fingerprint of what was written, so a later save tells a file the user changed since.
 */

/** What the writer needs of a vault; Obsidian's is `obsidianNoteVault`. */
export interface NoteVault {
  exists(path: string): boolean;
  createFolder(path: string): Promise<void>;
  /** Names (without extension) of the files with `extension` directly in `folder`. */
  fileNames(folder: string, extension: string): string[];
  /** Names of the folders directly in `folder`. */
  folderNames(folder: string): string[];
  create(path: string, text: string): Promise<void>;
  createBinary(path: string, data: ArrayBuffer): Promise<void>;
  replace(path: string, text: string): Promise<void>;
  replaceBinary(path: string, data: ArrayBuffer): Promise<void>;
  /** The file's text, or `null` where the file is gone. */
  read(path: string): Promise<string | null>;
  readBinary(path: string): Promise<ArrayBuffer | null>;
  /** Moves the file to the trash the user chose in Obsidian's settings. */
  trash(path: string): Promise<void>;
  /** Sets the properties `set` in the note's frontmatter and takes out those of `remove`; the rest of the note, its body included, stays. */
  patchProperties(path: string, set: NoteProperties, remove: readonly string[]): Promise<void>;
}

/** What an undo did, by path. */
export interface UndoResult {
  /** Files it had made, moved to the trash. */
  readonly removed: readonly string[];
  /** Files it had written over or taken away, put back as they were. */
  readonly restored: readonly string[];
  /** Files changed since: they stay. */
  readonly kept: readonly string[];
}

export interface WriteOptions {
  readonly onProgress?: (done: number, total: number) => void;
  /** Lets the window draw and take input; called whenever `budgetMs` of writing has passed. */
  readonly pause: () => Promise<void>;
  /** Stops the writing before its next file; what was written stays, and is told. */
  readonly signal?: AbortSignal;
  readonly now?: () => number;
}

/** Writing goes on this long before the window gets a turn. */
const BUDGET_MS = 12;

let turnChannel: MessageChannel | null = null;
const turnWaiting: (() => void)[] = [];

/** Yields to the event loop through a MessageChannel so backgrounded windows do not clamp it to 1 Hz like `setTimeout`. */
export function nextTurn(): Promise<void> {
  if (typeof MessageChannel !== 'function') return Promise.resolve();
  if (!turnChannel) {
    turnChannel = new MessageChannel();
    turnChannel.port1.onmessage = () => {
      turnWaiting.shift()?.();
    };
    (turnChannel.port1 as { unref?: () => void }).unref?.();
    (turnChannel.port2 as { unref?: () => void }).unref?.();
  }
  return new Promise((resolve) => {
    turnWaiting.push(resolve);
    turnChannel!.port2.postMessage(null);
  });
}

/** Calls `pause` whenever the budget is used up, so a long run of writes never holds the window. */
export function pacer(options: Pick<WriteOptions, 'pause' | 'now'>): () => Promise<void> {
  const now = options.now ?? ((): number => performance.now());
  let since = now();
  return async () => {
    if (now() - since < BUDGET_MS) return;
    await options.pause();
    since = now();
  };
}

/**
 * `folder` as the vault has it, each folder of it that is there by the name it has: "bestiary" is "Bestiary" where that is
 * there, as Windows and macOS keep one of the two. One still to be made gets a name every system takes.
 */
export function folderIn(vault: NoteVault, folder: string): string {
  return folderPath(folder).split('/').reduce((parent, name) => {
    const there = vault.folderNames(parent);
    const own = there.includes(name) ? name : there.find((each) => nameKey(each) === nameKey(name)) ?? safeNoteName(name, '');
    return own ? pathIn(parent, own) : parent;
  }, '');
}

/** Creates `folder` with every folder above it that is missing. */
export async function ensureFolder(vault: NoteVault, folder: string): Promise<void> {
  const parts = folderPath(folder).split('/').filter((part) => part.length > 0);
  for (let depth = 1; depth <= parts.length; depth++) {
    const path = parts.slice(0, depth).join('/');
    if (!vault.exists(path)) await vault.createFolder(path);
  }
}

export function isPicture(file: WrittenFile): boolean {
  return file.of.kind === 'art' || file.of.kind === 'token';
}

/** The fingerprint of the file as it is now; `null` where it is gone. */
export async function currentFingerprint(vault: NoteVault, file: WrittenFile): Promise<string | null> {
  if (isPicture(file)) {
    const data = await vault.readBinary(file.path);
    return data ? bytesFingerprint(data) : null;
  }
  const text = await vault.read(file.path);
  return text === null ? null : textFingerprint(text);
}

export function obsidianNoteVault(app: App): NoteVault {
  const fileAt = (path: string): TFile | null => {
    const file = app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? file : null;
  };
  const existing = (path: string): TFile => {
    const file = fileAt(path);
    if (!file) throw new Error(`${path} is no longer in the vault.`);
    return file;
  };
  return {
    exists: (path) => app.vault.getAbstractFileByPath(path) !== null,
    createFolder: async (path) => {
      await app.vault.createFolder(path);
    },
    fileNames: (folder, extension) => {
      const path = folderPath(folder);
      const found = path ? app.vault.getAbstractFileByPath(path) : app.vault.getRoot();
      if (!(found instanceof TFolder)) return [];
      return found.children.flatMap((child) => (child instanceof TFile && child.extension.toLowerCase() === extension ? [child.basename] : []));
    },
    folderNames: (folder) => {
      const found = folder ? app.vault.getAbstractFileByPath(folder) : app.vault.getRoot();
      return found instanceof TFolder ? found.children.flatMap((child) => (child instanceof TFolder ? [child.name] : [])) : [];
    },
    create: async (path, text) => {
      await app.vault.create(path, text);
    },
    createBinary: async (path, data) => {
      await app.vault.createBinary(path, data);
    },
    replace: async (path, text) => {
      await app.vault.modify(existing(path), text);
    },
    replaceBinary: async (path, data) => {
      await app.vault.modifyBinary(existing(path), data);
    },
    read: async (path) => {
      const file = fileAt(path);
      return file ? app.vault.read(file) : null;
    },
    readBinary: async (path) => {
      const file = fileAt(path);
      return file ? app.vault.readBinary(file) : null;
    },
    trash: async (path) => {
      const file = fileAt(path);
      if (file) await app.fileManager.trashFile(file);
    },
    patchProperties: async (path, set, remove) => {
      await app.fileManager.processFrontMatter(existing(path), (frontmatter: Record<string, unknown>) => {
        Object.assign(frontmatter, set);
        for (const key of remove) Reflect.deleteProperty(frontmatter, key);
      });
    },
  };
}
