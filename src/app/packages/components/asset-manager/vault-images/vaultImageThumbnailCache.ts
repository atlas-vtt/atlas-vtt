import { deviceProfile } from '../../../../platform/deviceProfile';

const MIB = 1024 ** 2;

export interface ThumbnailCacheLimits {
  readonly maxEntries: number;
  readonly maxBytes: number;
}

const DESKTOP_CACHE_LIMITS: ThumbnailCacheLimits = { maxEntries: 600, maxBytes: 16 * MIB };
const MOBILE_CACHE_LIMITS: ThumbnailCacheLimits = { maxEntries: 150, maxBytes: 4 * MIB };

export function thumbnailCacheLimits(): ThumbnailCacheLimits {
  return deviceProfile().memoryClass === 'mobile' ? MOBILE_CACHE_LIMITS : DESKTOP_CACHE_LIMITS;
}

interface CacheEntry {
  url: string | null;
  bytes: number;
}

/**
 * Bounded LRU cache of object URLs for vault image thumbnails.
 * Evicted and cleared entries immediately revoke their object URLs so memory
 * stays capped by both entry count and encoded bytes.
 */
export class VaultImageThumbnailCache {
  private readonly entries = new Map<string, CacheEntry>();
  private totalBytes = 0;

  constructor(private readonly limits: ThumbnailCacheLimits = thumbnailCacheLimits()) {}

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.totalBytes;
  }

  /** Returns the cached URL (or null for a known unreadable file), or undefined on a miss. */
  get(key: string): string | null | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    // Refresh recency in Map iteration order.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.url;
  }

  set(key: string, url: string | null, bytes: number): void {
    const existing = this.entries.get(key);
    if (existing) {
      this.totalBytes -= existing.bytes;
      if (existing.url && existing.url !== url) URL.revokeObjectURL(existing.url);
      this.entries.delete(key);
    }
    this.entries.set(key, { url, bytes });
    this.totalBytes += bytes;
    this.evict();
  }

  /** Revokes every cached object URL and empties the cache. */
  clear(): void {
    for (const entry of this.entries.values()) {
      if (entry.url) URL.revokeObjectURL(entry.url);
    }
    this.entries.clear();
    this.totalBytes = 0;
  }

  private evict(): void {
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= this.limits.maxEntries && this.totalBytes <= this.limits.maxBytes) break;
      this.entries.delete(key);
      this.totalBytes -= entry.bytes;
      if (entry.url) URL.revokeObjectURL(entry.url);
    }
  }
}
