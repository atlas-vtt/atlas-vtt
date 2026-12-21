import type { DraftPdf } from '../book/pdfRecord';
import { hashesIn, readWhole, removeWhole, setAsideUnreadable, writeWhole, type Disk } from './diskFiles';

export { FIRST_RETRY_MS, readWhole, removeWhole, setAsideUnreadable, WRITE_TRIES, writeWhole, type BookAdapter, type Disk } from './diskFiles';

/**
 * The plugin's own files, by book: one file per book in each folder, named by the PDF's SHA-256. A book's reads,
 * writes and removals share one queue across every folder, so they are done in the order they were asked for.
 */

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
  private readonly removedListeners = new Set<(sha256: string) => void>();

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
      await this.disk.queue.run(sha256, () => writeWhole(this.disk.adapter, this.dir, this.path(sha256), this.text(value), this.disk.ensuredDirs));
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

  /** Hears of every book removed from this folder. */
  onRemoved(listener: (sha256: string) => void): () => void {
    this.removedListeners.add(listener);
    return () => this.removedListeners.delete(listener);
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
      if (next !== value) await writeWhole(this.disk.adapter, this.dir, this.path(sha256), this.text(next), this.disk.ensuredDirs);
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
    return this.disk.queue.run(sha256, () => writeWhole(this.disk.adapter, this.dir, this.besidePath(sha256), this.text(value), this.disk.ensuredDirs));
  }

  /** Removes the book's file, the one beside it where the folder keeps one, and those set aside. */
  remove(sha256: string): Promise<void> {
    return this.disk.queue.run(sha256, () => this.removeNow(sha256));
  }

  /** Unqueued removal for callers already inside `sha256`'s queue turn (such as `BookStore.forget`). */
  async removeNow(sha256: string): Promise<void> {
    await Promise.all([
      removeWhole(this.disk.adapter, this.path(sha256)),
      this.spec.beside ? removeWhole(this.disk.adapter, this.besidePath(sha256)) : Promise.resolve(),
      this.removeAside(sha256),
    ]);
    for (const listener of this.removedListeners) listener(sha256);
  }

  private async removeAside(sha256: string): Promise<void> {
    if (!this.spec.setAside || !(await this.disk.adapter.exists(this.dir))) return;
    const aside = new RegExp(`/${sha256}\\.unreadable(?:-\\d+)?\\.json$`);
    const matches = (await this.disk.adapter.list(this.dir)).files.filter((file) => aside.test(file));
    if (matches.length > 0) await Promise.all(matches.map((file) => this.disk.adapter.remove(file)));
  }

  hashes(): Promise<ReadonlySet<string>> {
    return hashesIn(this.disk.adapter, this.dir, 'json', true, this.disk.ensuredDirs);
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
      await writeWhole(this.disk.adapter, this.dir, this.path(sha256), data, this.disk.ensuredDirs);
      return true;
    });
  }

  remove(sha256: string): Promise<void> {
    return this.disk.queue.run(sha256, () => this.removeNow(sha256));
  }

  removeNow(sha256: string): Promise<void> {
    return removeWhole(this.disk.adapter, this.path(sha256));
  }

  /** The books with a cover; one left half moved is drawn again, as its address names the file it was moved to. */
  hashes(): Promise<ReadonlySet<string>> {
    return hashesIn(this.disk.adapter, this.dir, 'png', false, this.disk.ensuredDirs);
  }
}
