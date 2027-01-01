import type { TFile } from 'obsidian';
import type { Timers } from '../companionTimers.ts';
import { FileRetry } from './fileRetry.ts';

// A note can move while a save waits, and another note can take its old path.
type SaveTarget = string | TFile;

interface Waiting {
  readonly books: Set<string>;
  readonly retry: FileRetry;
  save: () => Promise<void>;
  saving: Promise<void> | null;
}

/** A file holds back only its books and those joined to them by a change that must land in one write. */
export class FilesFirst {
  private readonly files = new Map<SaveTarget, Waiting>();
  private readonly links = new Map<string, Map<string, number>>();
  private turn = 0;

  constructor(private readonly timers: () => Timers, private readonly ready: () => void) {}

  /** An item can change hands more than once before any of the books reach disk. */
  together(keys: readonly string[]): void {
    const [first, ...others] = keys;
    if (!first) return;
    for (const other of others) {
      if (first === other) continue;
      this.join(first, other);
      this.join(other, first);
    }
  }

  private join(key: string, other: string): void {
    const links = this.links.get(key) ?? new Map<string, number>();
    links.set(other, this.turn);
    this.links.set(key, links);
  }

  private separate(key: string, other: string): void {
    const links = this.links.get(key);
    if (links?.delete(other) && !links.size) this.links.delete(key);
  }

  /** A handover made while this save is on its way still needs both books in the next one. */
  savingBooks(keys: readonly string[]): () => void {
    const turn = this.turn++;
    return () => {
      for (const key of keys) {
        for (const [other, joined] of this.links.get(key) ?? []) {
          if (joined > turn) continue;
          this.separate(key, other);
          this.separate(other, key);
        }
      }
    };
  }

  add(key: string, target: SaveTarget, save: () => Promise<void>): void {
    const path = typeof target === 'string' ? target : target.path;
    const file = this.files.get(target) ?? { books: new Set<string>(), retry: new FileRetry(path, this.timers()), save, saving: null };
    file.books.add(key);
    file.save = save;
    this.files.set(target, file);
  }

  private group(key: string): Set<string> {
    const group = new Set([key]);
    for (const book of group) for (const other of this.links.get(book)?.keys() ?? []) group.add(other);
    return group;
  }

  private holding(key: string): Waiting[] {
    if (!this.files.size) return [];
    const group = this.group(key);
    return [...this.files.values()].filter((file) => [...file.books].some((book) => group.has(book)));
  }

  holdsBook(key: string): boolean {
    return this.holding(key).length > 0;
  }

  async saving(key: string): Promise<void> {
    await Promise.all(this.holding(key).flatMap((file) => file.saving ?? []));
  }

  flush(): void {
    for (const [target, file] of this.files) {
      if (!file.saving && !file.retry.paused()) file.saving = this.save(target, file);
    }
  }

  private async save(target: SaveTarget, file: Waiting): Promise<void> {
    try {
      // A newer change may have reached the same editor while the previous save waited.
      for (;;) {
        const save = file.save;
        await Promise.resolve().then(save);
        if (file.save === save) break;
      }
    } catch {
      file.saving = null;
      file.retry.failed(() => this.flush());
      return;
    }
    this.files.delete(target);
    this.ready();
  }
}
