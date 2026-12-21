import type { DataAdapter } from 'obsidian';

/** The adapter calls `BookStore` makes. */
export type BookFiles = Pick<DataAdapter, 'exists' | 'read' | 'write' | 'remove' | 'rename' | 'mkdir' | 'copy'>;
export type FileMethod = keyof BookFiles;

/** One call the store made: its method and the path it named first. */
export interface FileCall {
  readonly method: FileMethod;
  readonly path: string;
}

export interface Disk {
  readonly files: Map<string, string>;
  readonly folders: Set<string>;
}

/** How the fake answers one call. */
export type Answer = 'acts' | 'throws' | 'writes in part' | 'acts, then the process ends';

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

export function diskOf(files: Record<string, string>): Disk {
  const disk: Disk = { files: new Map(Object.entries(files)), folders: new Set() };
  for (const path of disk.files.keys()) addFolders(disk, parentOf(path));
  return disk;
}

export const cloneDisk = (disk: Disk): Disk => ({ files: new Map(disk.files), folders: new Set(disk.folders) });

function addFolders(disk: Disk, folder: string): void {
  for (let path = folder; path; path = parentOf(path)) disk.folders.add(path);
}

function failure(code: string, call: FileCall): Error {
  return new Error(`${code}: ${call.method} ${call.path}`);
}

/**
 * A disk as Obsidian's desktop adapter keeps it: reading, removing or renaming a missing file fails, as does renaming
 * or copying onto a file that is there, and writing into a missing folder. Records every call; `answer`, asked as each
 * call is made and before it acts, may change the disk (another writer) or say how the call goes wrong.
 */
export class FakeBookFiles implements BookFiles {
  readonly calls: FileCall[] = [];
  answer: (call: FileCall, index: number) => Answer = () => 'acts';
  /** Settles once a call ended the process; no call answers after it. */
  readonly ended: Promise<void>;
  private end: () => void = () => undefined;
  private over = false;

  constructor(readonly disk: Disk) {
    this.ended = new Promise((resolve) => { this.end = resolve; });
  }

  exists(path: string): Promise<boolean> {
    return this.call({ method: 'exists', path }, () => this.disk.files.has(path) || this.disk.folders.has(path));
  }

  read(path: string): Promise<string> {
    return this.call({ method: 'read', path }, (call) => {
      const text = this.disk.files.get(path);
      if (text === undefined) throw failure('ENOENT', call);
      return text;
    });
  }

  write(path: string, data: string): Promise<void> {
    return this.call({ method: 'write', path }, (call) => {
      if (!this.disk.folders.has(parentOf(path))) throw failure('ENOENT', call);
      this.disk.files.set(path, data);
    }, data);
  }

  remove(path: string): Promise<void> {
    return this.call({ method: 'remove', path }, (call) => {
      if (!this.disk.files.delete(path)) throw failure('ENOENT', call);
    });
  }

  rename(path: string, newPath: string): Promise<void> {
    return this.call({ method: 'rename', path }, (call) => {
      const text = this.disk.files.get(path);
      if (text === undefined) throw failure('ENOENT', call);
      if (this.disk.files.has(newPath)) throw failure('EEXIST', call);
      this.disk.files.delete(path);
      this.disk.files.set(newPath, text);
    });
  }

  mkdir(path: string): Promise<void> {
    return this.call({ method: 'mkdir', path }, () => { addFolders(this.disk, path); });
  }

  copy(path: string, newPath: string): Promise<void> {
    return this.call({ method: 'copy', path }, (call) => {
      const text = this.disk.files.get(path);
      if (text === undefined) throw failure('ENOENT', call);
      if (this.disk.files.has(newPath)) throw failure('EEXIST', call);
      this.disk.files.set(newPath, text);
    });
  }

  private async call<T>(call: FileCall, act: (call: FileCall) => T, content = ''): Promise<T> {
    if (this.over) return new Promise<T>(() => undefined);
    const answer = this.answer(call, this.calls.push(call) - 1);
    await Promise.resolve();
    if (answer === 'throws') throw failure('EBUSY', call);
    if (answer === 'writes in part') {
      this.disk.files.set(call.path, content.slice(0, Math.floor(content.length / 2)));
      throw failure('ENOSPC', call);
    }
    const value = act(call);
    if (answer !== 'acts, then the process ends') return value;
    this.over = true;
    this.end();
    return new Promise<T>(() => undefined);
  }
}
