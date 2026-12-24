import type * as FsModule from 'node:fs';
import type * as CryptoModule from 'node:crypto';

/**
 * Random-access reader over a PDF's bytes: reads ranges on demand into MuPDF's buffer instead of
 * loading the whole file into memory, and computes SHA-256 by streaming fixed-size chunks.
 */

export type PdfFileInput =
  | { readonly kind: 'path'; readonly path: string }
  | Blob
  | ArrayBuffer;

/** Raised when a path-backed PDF disappeared or changed on disk since it was opened. */
export class PdfSourceGoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PdfSourceGoneError';
  }
}

export interface PdfByteSource {
  readonly byteLength: number;
  prepare(): void;
  /** Reads up to `length` bytes at `position` into `target` at `offset`; returns bytes read, or -1 on I/O failure. */
  read(target: Uint8Array, offset: number, length: number, position: number): number;
  takeError(): Error | null;
  /** The bytes' SHA-256, telling `read` how many it has read where it reads them in parts. */
  sha256(fallback: (bytes: Uint8Array) => Promise<string>, read?: (bytes: number) => void): Promise<string>;
  /** Releases any open OS file handle between requests while keeping the source usable. */
  idle(): void;
  close(): void;
}

const BLOCK_SIZE = 131_072;
const MAX_CACHED_BLOCKS = 64;
const HASH_CHUNK_BYTES = 1024 * 1024;

interface SyncFileReader {
  readAsArrayBuffer(blob: Blob): ArrayBuffer;
}

type BuiltinProcess = typeof process & { getBuiltinModule?: (id: string) => unknown };

function builtinModule<T>(id: string): T | null {
  if (typeof process === 'undefined') return null;
  const proc = process as BuiltinProcess;
  return typeof proc.getBuiltinModule === 'function' ? ((proc.getBuiltinModule(id) as T | undefined) ?? null) : null;
}

const nodeFs = (): typeof FsModule | null => builtinModule<typeof FsModule>('node:fs');
const nodeCrypto = (): typeof CryptoModule | null => builtinModule<typeof CryptoModule>('node:crypto');

function syncReaderCtor(): (new () => SyncFileReader) | null {
  if (typeof self === 'undefined') return null;
  const ctor: unknown = Reflect.get(self, 'FileReaderSync');
  return typeof ctor === 'function' ? (ctor as new () => SyncFileReader) : null;
}

/** LRU cache of fixed-size byte blocks, capped at `BLOCK_SIZE * MAX_CACHED_BLOCKS` (8 MiB). */
class BlockCache {
  private readonly blocks = new Map<number, Uint8Array>();

  read(byteLength: number, target: Uint8Array, offset: number, length: number, position: number, load: (start: number, count: number) => Uint8Array): number {
    if (position < 0 || position >= byteLength || length <= 0) return 0;
    let copied = 0;
    let pos = position;
    while (copied < length && pos < byteLength) {
      const index = Math.floor(pos / BLOCK_SIZE);
      let block = this.blocks.get(index);
      if (block) {
        this.blocks.delete(index);
        this.blocks.set(index, block);
      } else {
        const start = index * BLOCK_SIZE;
        block = load(start, Math.min(BLOCK_SIZE, byteLength - start));
        this.blocks.set(index, block);
        if (this.blocks.size > MAX_CACHED_BLOCKS) {
          const oldest = this.blocks.keys().next().value;
          if (oldest !== undefined) this.blocks.delete(oldest);
        }
      }
      const within = pos - index * BLOCK_SIZE;
      const take = Math.min(length - copied, block.byteLength - within);
      if (take <= 0) break;
      target.set(block.subarray(within, within + take), offset + copied);
      copied += take;
      pos += take;
    }
    return copied;
  }

  clear(): void {
    this.blocks.clear();
  }
}

export function memoryByteSource(bytes: Uint8Array): PdfByteSource {
  return {
    byteLength: bytes.byteLength,
    prepare(): void {},
    read(target, offset, length, position): number {
      const count = Math.max(0, Math.min(length, bytes.byteLength - position));
      target.set(bytes.subarray(position, position + count), offset);
      return count;
    },
    takeError: () => null,
    sha256: (fallback) => fallback(bytes),
    idle(): void {},
    close(): void {},
  };
}

function readExact(fs: typeof FsModule, fd: number, into: Uint8Array, start: number, count: number): number {
  let filled = 0;
  while (filled < count) {
    const got = fs.readSync(fd, into, filled, count - filled, start + filled);
    if (got <= 0) break;
    filled += got;
  }
  return filled;
}

class PathByteSource implements PdfByteSource {
  readonly byteLength: number;
  private readonly mtimeMs: number;
  private readonly cache = new BlockCache();
  private fd: number | null = null;
  private active = 0;
  private failed: Error | null = null;

  constructor(private readonly fs: typeof FsModule, private readonly path: string) {
    const { fd, size, mtimeMs } = this.openChecked();
    this.byteLength = size;
    this.mtimeMs = mtimeMs;
    this.fd = fd;
  }

  private openChecked(): { fd: number; size: number; mtimeMs: number } {
    let fd: number;
    try {
      fd = this.fs.openSync(this.path, 'r');
    } catch (error: unknown) {
      throw new PdfSourceGoneError(error instanceof Error ? error.message : String(error));
    }
    try {
      const stat = this.fs.fstatSync(fd);
      return { fd, size: stat.size, mtimeMs: stat.mtimeMs };
    } catch (error: unknown) {
      try { this.fs.closeSync(fd); } catch { /* already closed */ }
      throw new PdfSourceGoneError(error instanceof Error ? error.message : String(error));
    }
  }

  private ensureOpen(): number {
    if (this.fd !== null) return this.fd;
    const { fd, size, mtimeMs } = this.openChecked();
    if (size !== this.byteLength || mtimeMs !== this.mtimeMs) {
      try { this.fs.closeSync(fd); } catch { /* already closed */ }
      this.cache.clear();
      throw new PdfSourceGoneError('The PDF file changed on disk.');
    }
    this.fd = fd;
    return fd;
  }

  prepare(): void {
    this.ensureOpen();
    this.active++;
  }

  read(target: Uint8Array, offset: number, length: number, position: number): number {
    try {
      return this.cache.read(this.byteLength, target, offset, length, position, (start, count) => {
        const fd = this.ensureOpen();
        const block = new Uint8Array(count);
        const filled = readExact(this.fs, fd, block, start, count);
        return filled === count ? block : block.subarray(0, filled);
      });
    } catch (error: unknown) {
      this.failed = error instanceof Error ? error : new PdfSourceGoneError(String(error));
      return -1;
    }
  }

  takeError(): Error | null {
    const error = this.failed;
    this.failed = null;
    return error;
  }

  async sha256(fallback: (bytes: Uint8Array) => Promise<string>, read: (bytes: number) => void = () => undefined): Promise<string> {
    this.prepare();
    try {
      const fd = this.fd;
      if (fd === null) throw new PdfSourceGoneError('The PDF file is closed.');
      const crypto = nodeCrypto();
      if (!crypto) {
        const whole = new Uint8Array(this.byteLength);
        const filled = readExact(this.fs, fd, whole, 0, this.byteLength);
        return await fallback(filled === this.byteLength ? whole : whole.subarray(0, filled));
      }
      const hash = crypto.createHash('sha256');
      const chunk = new Uint8Array(Math.min(HASH_CHUNK_BYTES, Math.max(1, this.byteLength)));
      for (let pos = 0; pos < this.byteLength; pos += chunk.byteLength) {
        const count = Math.min(chunk.byteLength, this.byteLength - pos);
        const filled = readExact(this.fs, fd, chunk, pos, count);
        if (filled <= 0) break;
        hash.update(filled === chunk.byteLength ? chunk : chunk.subarray(0, filled));
        read(pos + filled);
      }
      return hash.digest('hex');
    } finally {
      this.idle();
    }
  }

  idle(): void {
    if (this.active > 0) this.active--;
    if (this.active > 0) return;
    const fd = this.fd;
    if (fd === null) return;
    this.fd = null;
    try { this.fs.closeSync(fd); } catch { /* handle already invalid */ }
  }

  close(): void {
    this.active = 0;
    this.idle();
    this.cache.clear();
  }
}

class SyncBlobByteSource implements PdfByteSource {
  readonly byteLength: number;
  private readonly cache = new BlockCache();
  private failed: Error | null = null;

  constructor(private readonly blob: Blob, private readonly reader: SyncFileReader) {
    this.byteLength = blob.size;
  }

  prepare(): void {}

  read(target: Uint8Array, offset: number, length: number, position: number): number {
    try {
      return this.cache.read(this.byteLength, target, offset, length, position, (start, count) => {
        return new Uint8Array(this.reader.readAsArrayBuffer(this.blob.slice(start, start + count)));
      });
    } catch (error: unknown) {
      this.failed = error instanceof Error ? error : new PdfSourceGoneError(String(error));
      return -1;
    }
  }

  takeError(): Error | null {
    const error = this.failed;
    this.failed = null;
    return error;
  }

  async sha256(fallback: (bytes: Uint8Array) => Promise<string>, read: (bytes: number) => void = () => undefined): Promise<string> {
    const crypto = nodeCrypto();
    if (!crypto) return fallback(new Uint8Array(await this.blob.arrayBuffer()));
    const hash = crypto.createHash('sha256');
    for (let pos = 0; pos < this.byteLength; pos += HASH_CHUNK_BYTES) {
      const end = Math.min(this.byteLength, pos + HASH_CHUNK_BYTES);
      hash.update(new Uint8Array(this.reader.readAsArrayBuffer(this.blob.slice(pos, end))));
      read(end);
    }
    return hash.digest('hex');
  }

  idle(): void {}

  close(): void {
    this.cache.clear();
  }
}

/** Opens a random-access byte source for `input`, reading ranges on demand wherever the runtime supports it. */
export async function openByteSource(input: PdfFileInput): Promise<PdfByteSource> {
  if (input instanceof ArrayBuffer) return memoryByteSource(new Uint8Array(input));
  if (input instanceof Blob) {
    const Reader = syncReaderCtor();
    if (Reader) return new SyncBlobByteSource(input, new Reader());
    return memoryByteSource(new Uint8Array(await input.arrayBuffer()));
  }
  const fs = nodeFs();
  if (!fs) throw new PdfSourceGoneError('Local file access is not available.');
  return new PathByteSource(fs, input.path);
}
