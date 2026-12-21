import type { PageBitmap } from '../../worker/protocol';

/** Compact in-memory WebP/JPEG limits per book: ~600 thumbnails fit in ~10–15 MB instead of ~600 MB of raw bitmaps. */
export const WARM_THUMB_LIMITS = { count: 600, bytes: 24 * 1024 * 1024 } as const;
/** At most this many recently opened books retain a warm encoded thumbnail cache across close/reopen. */
const MAX_WARM_BOOKS = 6;
const ENCODE_QUALITY = 0.78;

export interface WarmThumbCodec {
  /** Synchronously copies `bitmap` pixels and returns a Promise of compressed bytes, or `null` when unavailable. */
  encode(bitmap: PageBitmap): Promise<Blob> | null;
  /** Decodes a compressed thumbnail back into a drawable `PageBitmap`. */
  decode(blob: Blob, width: number, height: number): Promise<PageBitmap>;
}

interface WarmEntry {
  readonly blob: Blob;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

const defaultCodec: WarmThumbCodec = {
  encode(bitmap: PageBitmap): Promise<Blob> | null {
    if (typeof OffscreenCanvas === 'undefined' || !bitmap.bitmap || bitmap.bitmap.width === 0 || bitmap.bitmap.height === 0) return null;
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return null;
    // Blit synchronously before the hot LRU closes the source ImageBitmap; encoding runs off the main thread.
    context.drawImage(bitmap.bitmap, 0, 0);
    return canvas.convertToBlob({ type: 'image/webp', quality: ENCODE_QUALITY }).catch(() => canvas.convertToBlob({ type: 'image/jpeg', quality: ENCODE_QUALITY }));
  },
  async decode(blob: Blob, width: number, height: number): Promise<PageBitmap> {
    const bitmap = await createImageBitmap(blob);
    return { width: bitmap.width || width, height: bitmap.height || height, bitmap, rgba: null };
  },
};

/**
 * Second-tier compact thumbnail cache: holds evicted thumbnails as compressed WebP/JPEG blobs so scrolling back
 * through a 400-page book or reopening a book decodes in ~1 ms instead of re-rendering with MuPDF.
 */
export class ThumbWarmCache {
  private readonly entries = new Map<string, WarmEntry>();
  private bytes = 0;
  private generation = 0;

  constructor(
    private readonly limits: { readonly count: number; readonly bytes: number } = WARM_THUMB_LIMITS,
    private readonly codec: WarmThumbCodec = defaultCodec,
  ) {}

  /** Captures `bitmap` into compressed storage before the caller closes it; safe no-op when OffscreenCanvas is absent. */
  capture(key: string, bitmap: PageBitmap): void {
    if (this.entries.has(key)) return;
    let encoded: Promise<Blob> | null;
    try {
      encoded = this.codec.encode(bitmap);
    } catch {
      return;
    }
    if (!encoded) return;
    const gen = this.generation;
    const { width, height } = bitmap;
    void encoded.then((blob) => {
      if (this.generation !== gen || blob.size === 0 || blob.size > this.limits.bytes) return;
      this.store(key, { blob, width, height, bytes: blob.size });
    }, () => undefined);
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  /** Re-hydrates a cached thumbnail from its compact blob, closing the decoded bitmap if `signal` aborted in flight. */
  async decode(key: string, signal: AbortSignal): Promise<PageBitmap | null> {
    const entry = this.entries.get(key);
    if (!entry || signal.aborted) return null;
    this.entries.delete(key);
    this.entries.set(key, entry);
    try {
      const decoded = await this.codec.decode(entry.blob, entry.width, entry.height);
      if (signal.aborted) {
        decoded.bitmap?.close();
        return null;
      }
      return decoded;
    } catch {
      this.remove(key);
      return null;
    }
  }

  clear(): void {
    this.generation++;
    this.entries.clear();
    this.bytes = 0;
  }

  get size(): number {
    return this.entries.size;
  }

  get totalBytes(): number {
    return this.bytes;
  }

  private store(key: string, entry: WarmEntry): void {
    this.remove(key);
    this.entries.set(key, entry);
    this.bytes += entry.bytes;
    for (const [oldest, victim] of this.entries) {
      if (this.entries.size <= this.limits.count && this.bytes <= this.limits.bytes) break;
      if (oldest === key) break;
      this.entries.delete(oldest);
      this.bytes -= victim.bytes;
    }
  }

  private remove(key: string): void {
    const existing = this.entries.get(key);
    if (!existing) return;
    this.entries.delete(key);
    this.bytes -= existing.bytes;
  }
}

const byBookHash = new Map<string, ThumbWarmCache>();

/** Book-scoped warm cache keyed by PDF SHA-256 (used only at default PDF layers so layer overrides never leak across views). */
export function warmThumbCacheForBook(sha256: string): ThumbWarmCache {
  const existing = byBookHash.get(sha256);
  if (existing) {
    byBookHash.delete(sha256);
    byBookHash.set(sha256, existing);
    return existing;
  }
  const created = new ThumbWarmCache();
  byBookHash.set(sha256, created);
  while (byBookHash.size > MAX_WARM_BOOKS) {
    const oldest = byBookHash.keys().next().value;
    if (oldest === undefined) break;
    byBookHash.get(oldest)?.clear();
    byBookHash.delete(oldest);
  }
  return created;
}

/** Clears shared warm caches (tests). */
export function clearBookWarmCaches(): void {
  for (const cache of byBookHash.values()) cache.clear();
  byBookHash.clear();
}
