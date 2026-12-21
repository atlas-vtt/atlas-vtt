import type { KeyedQueue } from './keyedQueue';

/**
 * Low-level atomic file I/O over Obsidian's `DataAdapter`: writes go through a `.tmp` sibling and rename over the
 * target so a crash never leaves a half-written file, and reads recover from `.tmp` if a move was cut off.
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
  /** Directories already verified to exist on `adapter`, evicted on write failure so retries recreate them. */
  readonly ensuredDirs?: Set<string>;
}

const temporary = (path: string): string => `${path}.tmp`;

/**
 * A write is tried this often in all, each try after twice the wait before the one before it: a file a sync tool or a
 * virus scanner holds open cannot be removed on Windows, and is let go within moments.
 */
export const WRITE_TRIES = 4;
export const FIRST_RETRY_MS = 250;

async function writeOnce(adapter: BookAdapter, dir: string, path: string, data: string | ArrayBuffer, ensuredDirs?: Set<string>): Promise<void> {
  if (!ensuredDirs?.has(dir)) {
    if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
    ensuredDirs?.add(dir);
  }
  if (typeof data === 'string') await adapter.write(temporary(path), data);
  else await adapter.writeBinary(temporary(path), data);
  if (await adapter.exists(path)) await adapter.remove(path);
  await adapter.rename(temporary(path), path);
}

/** Writes `data` to `path` through a second file, tried again a few times where it fails; called inside the queue of what it writes. */
export async function writeWhole(adapter: BookAdapter, dir: string, path: string, data: string | ArrayBuffer, ensuredDirs?: Set<string>): Promise<void> {
  for (let tried = 1; ; tried++) {
    try {
      return await writeOnce(adapter, dir, path, data, ensuredDirs);
    } catch (error: unknown) {
      ensuredDirs?.delete(dir);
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
      console.error(`[Atlas Books] The ${kind} ${each} could not be read`, error);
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
  console.error(`[Atlas Books] ${path} could not be read and was set aside as ${aside}`);
  return true;
}

export async function removeWhole(adapter: BookAdapter, path: string): Promise<void> {
  await Promise.all([path, temporary(path)].map(async (each) => {
    if (await adapter.exists(each)) await adapter.remove(each);
  }));
}

/** The books a folder holds a file of; `halfMoved`: one a crash left half moved counts. */
export async function hashesIn(adapter: BookAdapter, dir: string, extension: string, halfMoved: boolean, ensuredDirs?: Set<string>): Promise<ReadonlySet<string>> {
  if (!(await adapter.exists(dir))) return new Set();
  ensuredDirs?.add(dir);
  const name = new RegExp(`([0-9a-f]{64})\\.${extension}${halfMoved ? '(?:\\.tmp)?' : ''}$`);
  const { files } = await adapter.list(dir);
  const hashes = new Set<string>();
  for (const file of files) {
    const match = name.exec(file);
    if (match?.[1]) hashes.add(match[1]);
  }
  return hashes;
}
