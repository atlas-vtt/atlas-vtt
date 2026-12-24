import { describe, expect, it, vi } from 'vitest';
import { Covers } from '../../src/library/covers';
import { WorkerTaskError } from '../../src/worker/protocol';
import type { CoverFiles } from '../../src/store/bookFiles';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

/** A promise the test settles. */
interface Held<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function held<T>(): Held<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** The covers folder in memory: `exists` and `hashes` answer only once the test lets them where it holds them. */
function folder(on: string[] = []): { covers: CoverFiles; files: Set<string>; asks: { exists: Held<boolean> | null; hashes: Held<ReadonlySet<string>> | null } } {
  const files = new Set(on);
  const asks: { exists: Held<boolean> | null; hashes: Held<ReadonlySet<string>> | null } = { exists: null, hashes: null };
  const parts: Pick<CoverFiles, 'path' | 'resourcePath' | 'exists' | 'write' | 'remove' | 'hashes'> = {
    path: (sha256) => `covers/${sha256}.png`,
    resourcePath: (sha256) => `app://covers/${sha256}.png`,
    exists: (sha256) => asks.exists?.promise ?? Promise.resolve(files.has(sha256)),
    write: async (sha256, _data, wanted = () => true) => {
      if (!wanted()) return false;
      files.add(sha256);
      return true;
    },
    remove: async (sha256) => { files.delete(sha256); },
    hashes: () => asks.hashes?.promise ?? Promise.resolve(new Set(files)),
  };
  return { covers: parts as CoverFiles, files, asks };
}

const picture = (): Promise<ArrayBuffer> => Promise.resolve(new ArrayBuffer(4));
const turns = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('a book\'s cover', () => {
  it('is not known for a book forgotten while the folder said whether it held its cover', async () => {
    const { covers: files, asks } = folder([A]);
    const covers = new Covers(files);
    asks.exists = held<boolean>();
    covers.make(A, picture);
    await turns();
    await covers.remove(A);
    asks.exists.resolve(true);
    await turns();
    expect(covers.getSnapshot().has(A)).toBe(false);
  });

  it('is drawn for a book opened again while the cover of its first opening failed', async () => {
    const { covers: files, files: drawn } = folder();
    const covers = new Covers(files);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const first = held<ArrayBuffer>();
    covers.make(A, () => first.promise);
    await turns();
    // The book is forgotten, its document closes and its drawing fails, after it was opened again.
    covers.forgotten(A);
    covers.make(A, picture);
    first.reject(new Error('The document closed.'));
    await turns();
    await turns();
    expect([covers.getSnapshot().has(A), drawn.has(A)]).toEqual([true, true]);
  });

  it('is let go quietly when its PDF reader closes while it is drawn, and a real failure to draw it is logged', async () => {
    const { covers: files } = folder();
    const covers = new Covers(files);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logged.mockClear();
    covers.make(A, () => Promise.reject(new WorkerTaskError('disposed', 'The PDF reader was closed.')));
    await turns();
    expect(logged).not.toHaveBeenCalled();
    covers.make(B, () => Promise.reject(new WorkerTaskError('crashed', 'The PDF reader stopped.')));
    await turns();
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });

  it('drawn or forgotten while the folder was read stays so once it is read', async () => {
    const { covers: files, asks } = folder([B]);
    const covers = new Covers(files);
    asks.hashes = held<ReadonlySet<string>>();
    const loading = covers.load();
    covers.make(A, picture);
    await turns();
    await covers.remove(B);
    asks.hashes.resolve(new Set([B]));
    await loading;
    expect([...covers.getSnapshot()]).toEqual([A]);
  });
});
