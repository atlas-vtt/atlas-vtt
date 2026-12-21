import type { DraftPdf } from '../book/pdfRecord';
import type { KeyedQueue } from './keyedQueue';

/**
 * The plugin's own files, by book: one file per book in each folder, named by the PDF's SHA-256. A file is written to a
 * second file first and then moved over the first, so a crash leaves the old one or the new one, never half of one, and
 * a file left half moved is read in place of one that is gone. A book's reads, writes and removals share one queue
 * across every folder, so they are done in the order they were asked for.
 */

/** What of Obsidian's `DataAdapter` the plugin's files use. */
export interface BookAdapter {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  writeBinary(path: string, data: ArrayBuffer): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  list(path: string): Promise<{ readonly files: readonly string[] }>;
  stat(path: string): Promise<{ readonly mtime: number } | null>;
  getResourcePath(path: string): string;
}

/** The adapter and the one queue every file of a book is written in. */
export interface Disk {
  readonly adapter: BookAdapter;
  readonly queue: KeyedQueue;
}

const temporary = (path: string): string => `${path}.tmp`;

/**
 * A write is tried this often in all, each try after twice the wait before the one before it: a file a sync tool or a
 * virus scanner holds open cannot be removed on Windows, and is let go within moments.
 */
export const WRITE_TRIES = 4;
export const FIRST_RETRY_MS = 250;

async function writeOnce(adapter: BookAdapter, dir: string, path: string, data: string | ArrayBuffer): Promise<void> {
  if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
  if (typeof data === 'string') await adapter.write(temporary(path), data);
  else await adapter.writeBinary(temporary(path), data);
  if (await adapter.exists(path)) await adapter.remove(path);
  await adapter.rename(temporary(path), path);
}

/** Writes `data` to `path` through a second file, tried again a few times where it fails; called inside the queue of what it writes. */
export async function writeWhole(adapter: BookAdapter, dir: string, path: string, data: string | ArrayBuffer): Promise<void> {
  for (let tried = 1; ; tried++) {
    try {
      return await writeOnce(adapter, dir, path, data);
    } catch (error: unknown) {
      if (tried >= WRITE_TRIES) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, FIRST_RETRY_MS * 2 ** (tried - 1)));
    }
  }
}

/** The file at `path` as `parse` takes it, else the one a crash left half moved; `null` where neither is one. */
export async function readWhole<T>(adapter: BookAdapter, path: string, parse: (text: string) => T | null, kind: string): Promise<T | null> {
  for (const each of [path, temporary(path)]) {
    try {
      if (!(await adapter.exists(each))) continue;
      const value = parse(await adapter.read(each));
      if (value !== null) return value;
    } catch (error: unknown) {
      console.error(`[Atlas Statblock Importer] The ${kind} ${each} could not be read`, error);
    }
  }
  return null;
}

/** Where a file set aside from `path` goes: `<name>.unreadable.json`, numbered where that is taken. */
async function asidePath(adapter: Pick<BookAdapter, 'exists'>, path: string): Promise<string> {
  const base = path.replace(/\.json$/, '');
  for (let count = 0; ; count++) {
    const aside = `${base}.unreadable${count === 0 ? '' : `-${count}`}.json`;
    if (!(await adapter.exists(aside))) return aside;
  }
}

/**
 * Moves the file at `path` aside where it stands and `parse` refuses it, so nothing is written over what a newer version
 * or a sync cut off left there; says whether it did. A file that cannot be read at all throws, and is not written over either.
 */
export async function setAsideUnreadable(adapter: Pick<BookAdapter, 'exists' | 'read' | 'rename'>, path: string, parse: (text: string) => unknown): Promise<boolean> {
  if (!(await adapter.exists(path)) || parse(await adapter.read(path)) !== null) return false;
  const aside = await asidePath(adapter, path);
  await adapter.rename(path, aside);
  console.error(`[Atlas Statblock Importer] ${path} could not be read and was set aside as ${aside}`);
  return true;
}

export async function removeWhole(adapter: BookAdapter, path: string): Promise<void> {
  for (const each of [path, temporary(path)]) {
    if (await adapter.exists(each)) await adapter.remove(each);
  }
}

/** The books a folder holds a file of; `halfMoved`: one a crash left half moved counts. */
async function hashesIn(adapter: BookAdapter, dir: string, extension: string, halfMoved: boolean): Promise<ReadonlySet<string>> {
  if (!(await adapter.exists(dir))) return new Set();
  const name = new RegExp(`([0-9a-f]{64})\\.${extension}${halfMoved ? '(?:\\.tmp)?' : ''}$`);
  const { files } = await adapter.list(dir);
  return new Set(files.flatMap((file) => name.exec(file)?.[1] ?? []));
}

/** What a folder of JSON files is: how each is read back, which book a value is of, and what it is called in a log. */
export interface PartSpec<T> {
  readonly kind: string;
  readonly parse: (text: string, sha256: string) => T | null;
  readonly hashOf: (value: T) => string;
  /** The value as its file holds it, where that is not the value itself. */
  readonly file?: (value: T) => unknown;
  /** Names the file kept beside the book's own (`<sha256>.<beside>.json`), for a value that must never be written over that file. */
  readonly beside?: string;
  /** The file holds the user's work: one that cannot be read is set aside as its book opens (`open`), and this is told. */
  readonly setAside?: (pdf: DraftPdf) => void;
  /** Told of the book whose file could not be written, however often it was tried. */
  readonly unwritten?: (sha256: string) => void;
}

/** One folder of a book's JSON files: drafts, readings, reader records or PDF summaries. */
export class BookFiles<T> {
  private readonly listeners = new Set<(value: T) => void>();

  constructor(
    private readonly disk: Disk,
    readonly dir: string,
    private readonly spec: PartSpec<T>,
    /** Told of every value written, once it is on disk; `worked`: a write the user's work made, which `update` is not. */
    private readonly written: (value: T, worked: boolean) => Promise<void> = async () => undefined,
  ) {}

  path(sha256: string): string {
    return `${this.dir}/${sha256}.json`;
  }

  /** The book's file, once the writes asked for before are done; `null` where it has none or the file is not one. */
  read(sha256: string): Promise<T | null> {
    return this.readWith(sha256, (text) => this.spec.parse(text, sha256));
  }

  /**
   * The book's file as its book opens, after which it may be written: where it stands and cannot be read it is set aside
   * first (`setAsideUnreadable`), never written over, and `PartSpec.setAside` is told.
   */
  async open(pdf: DraftPdf): Promise<T | null> {
    const { sha256 } = pdf;
    const parse = (text: string): T | null => this.spec.parse(text, sha256);
    const { value, setAside } = await this.disk.queue.run(sha256, async () => {
      const read = await readWhole(this.disk.adapter, this.path(sha256), parse, this.spec.kind);
      return { value: read, setAside: read === null && (await setAsideUnreadable(this.disk.adapter, this.path(sha256), parse)) };
    });
    if (setAside) this.spec.setAside?.(pdf);
    return value;
  }

  /** The book's file as `parse` takes it, in the book's queue. */
  readWith<U>(sha256: string, parse: (text: string) => U | null): Promise<U | null> {
    return this.disk.queue.run(sha256, () => readWhole(this.disk.adapter, this.path(sha256), parse, this.spec.kind));
  }

  async write(value: T): Promise<void> {
    const sha256 = this.spec.hashOf(value);
    try {
      await this.disk.queue.run(sha256, () => writeWhole(this.disk.adapter, this.dir, this.path(sha256), this.text(value)));
    } catch (error: unknown) {
      this.spec.unwritten?.(sha256);
      throw error;
    }
    this.tell(value);
    await this.written(value, true);
  }

  /** Hears of every value written, once it is on disk. */
  onWritten(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(value: T): void {
    for (const listener of this.listeners) listener(value);
  }

  /**
   * Changes the book's file by `change`, after the writes asked for before it and before any asked for after it, so a
   * book no job holds is changed by one writer. It counts as no work on the book. The value as changed; `null` where
   * there is none.
   */
  async update(sha256: string, change: (value: T) => T): Promise<T | null> {
    const changed = await this.disk.queue.run(sha256, async () => {
      const value = await readWhole(this.disk.adapter, this.path(sha256), (text) => this.spec.parse(text, sha256), this.spec.kind);
      if (value === null) return null;
      const next = change(value);
      if (next !== value) await writeWhole(this.disk.adapter, this.dir, this.path(sha256), this.text(next));
      return { next, written: next !== value };
    });
    if (changed?.written) {
      this.tell(changed.next);
      await this.written(changed.next, false);
    }
    return changed?.next ?? null;
  }

  private text(value: T): string {
    return `${JSON.stringify(this.spec.file?.(value) ?? value)}\n`;
  }

  /** The file beside the book's own (`PartSpec.beside`). */
  besidePath(sha256: string): string {
    return `${this.dir}/${sha256}.${this.spec.beside ?? 'beside'}.json`;
  }

  readBeside(sha256: string): Promise<T | null> {
    return this.disk.queue.run(sha256, () => readWhole(this.disk.adapter, this.besidePath(sha256), (text) => this.spec.parse(text, sha256), this.spec.kind));
  }

  writeBeside(value: T): Promise<void> {
    const sha256 = this.spec.hashOf(value);
    return this.disk.queue.run(sha256, () => writeWhole(this.disk.adapter, this.dir, this.besidePath(sha256), this.text(value)));
  }

  /** Removes the book's file, the one beside it where the folder keeps one, and those set aside. */
  remove(sha256: string): Promise<void> {
    return this.disk.queue.run(sha256, async () => {
      await removeWhole(this.disk.adapter, this.path(sha256));
      if (this.spec.beside) await removeWhole(this.disk.adapter, this.besidePath(sha256));
      if (!this.spec.setAside || !(await this.disk.adapter.exists(this.dir))) return;
      const aside = new RegExp(`/${sha256}\\.unreadable(?:-\\d+)?\\.json$`);
      for (const file of (await this.disk.adapter.list(this.dir)).files) if (aside.test(file)) await this.disk.adapter.remove(file);
    });
  }

  hashes(): Promise<ReadonlySet<string>> {
    return hashesIn(this.disk.adapter, this.dir, 'json', true);
  }

  /** When the book's file was last written; 0 where it has none. */
  async changedAt(sha256: string): Promise<number> {
    return (await this.disk.adapter.stat(this.path(sha256)).catch(() => null))?.mtime ?? 0;
  }
}

/** The books' covers, `covers/<sha256>.png`, written whole in their book's queue. */
export class CoverFiles {
  constructor(private readonly disk: Disk, readonly dir: string) {}

  path(sha256: string): string {
    return `${this.dir}/${sha256}.png`;
  }

  /** The address the cover is shown by; Obsidian stamps a file of a hidden folder with the time on every call. */
  resourcePath(sha256: string): string {
    return this.disk.adapter.getResourcePath(this.path(sha256));
  }

  exists(sha256: string): Promise<boolean> {
    return this.disk.adapter.exists(this.path(sha256));
  }

  /** Writes the cover unless `wanted` says, once its turn has come, that it is no longer asked for. */
  write(sha256: string, data: ArrayBuffer, wanted: () => boolean = () => true): Promise<boolean> {
    return this.disk.queue.run(sha256, async () => {
      if (!wanted()) return false;
      await writeWhole(this.disk.adapter, this.dir, this.path(sha256), data);
      return true;
    });
  }

  remove(sha256: string): Promise<void> {
    return this.disk.queue.run(sha256, () => removeWhole(this.disk.adapter, this.path(sha256)));
  }

  /** The books with a cover; one left half moved is drawn again, as its address names the file it was moved to. */
  hashes(): Promise<ReadonlySet<string>> {
    return hashesIn(this.disk.adapter, this.dir, 'png', false);
  }
}
