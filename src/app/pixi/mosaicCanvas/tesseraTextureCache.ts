/**
 * The GPU side of one map's tesserae: one texture per tessera, kept while its budget holds them (`TesseraBudget`,
 * which the maps of a view share), the least recently used that nothing pins going first. PIXI's texture
 * garbage collection is switched off for these textures: it would unload a retained tessera that was not drawn
 * for a while. Uploads are spread over frames within a time budget (`UploadPacer`), in the order the owners pin
 * their tesserae: whoever pins puts the tesserae it needs most first.
 */
import { ImageSource, Rectangle, Texture, type TextureSource, type Ticker } from 'pixi.js';
import { tesseraKey, type PixelRect, type TesseraRef } from './pyramid';
import { DESKTOP_BUDGETS } from '../../platform/deviceBudgets';
import { TesseraBudget, type TesseraBudgetMember, type TesseraBudgetRank } from './tesseraBudget';
import type { UploadPacer } from './uploadPacer';

/** GPU memory the tessera textures of a cache with a budget of its own may take, beyond the pinned ones, where it is told none. */
export const TESSERA_TEXTURE_BUDGET_BYTES = DESKTOP_BUDGETS.tileTextureBudget;

/** The part of a renderer the cache uses. */
export interface TesseraUploader {
  texture: { initSource(source: TextureSource): unknown };
}

export interface TesseraTextureCacheOptions {
  ticker: Ticker;
  /** The renderer that draws the tesserae; null uploads nothing ahead (they upload when first drawn). */
  renderer: TesseraUploader | null;
  /** Asks for a render once uploaded textures can be drawn (`requestRender(app)`). */
  requestRender: () => void;
  /** The budget the cache shares with the other maps of its view, and its rank in it; one of its own when unset. */
  budget?: { shared: TesseraBudget; rank: TesseraBudgetRank };
  /** The bytes and pacing of a budget of its own. */
  budgetBytes?: number;
  pacer?: UploadPacer;
  /** While true, every tessera that arrived uploads in the next frame: nothing is drawn meanwhile whose frames the uploads would slow. */
  uploadAtOnce?: () => boolean;
}

interface Entry {
  texture: Texture;
  bitmap: ImageBitmap;
  bytes: number;
  ready: boolean;
  /** When it was last used (`TesseraBudget.stamp`). */
  used: number;
}

/** A tessera texture's key: the pyramid's identity (its source hash) and the tessera, "hash/level/col/row". */
export function tesseraTextureKey(pyramidKey: string, tessera: TesseraRef): string {
  return `${pyramidKey}/${tesseraKey(tessera)}`;
}

export class TesseraTextureCache {
  private readonly entries = new Map<string, Entry>();
  private readonly uploads = new Set<string>();
  private readonly pins = new Map<object, ReadonlySet<string>>();
  private readonly listeners = new Set<(key: string) => void>();
  private readonly budget: TesseraBudget;
  private readonly member: TesseraBudgetMember;
  private readonly leave: () => void;
  private totalBytes = 0;
  private destroyed = false;

  constructor(private readonly options: TesseraTextureCacheOptions) {
    const { ticker, budgetBytes = TESSERA_TEXTURE_BUDGET_BYTES, pacer } = options;
    this.budget = options.budget?.shared ?? new TesseraBudget({ ticker, budgetBytes, ...(pacer && { pacer }) });
    this.member = {
      rank: options.budget?.rank ?? 'main',
      bytes: () => this.totalBytes,
      evictable: () => this.evictable(),
      delete: key => this.delete(key),
      // Read on every frame: an idle map walks none of its pins.
      waiting: () => (this.uploads.size === 0 ? [] : [...this.waiting()]),
      upload: key => this.uploadOne(key),
      uploadAtOnce: () => this.options.uploadAtOnce?.() ?? false,
      uploaded: keys => this.uploaded(keys),
    };
    this.leave = this.budget.join(this.member);
  }

  /** Bytes the cached tesserae take, at four per pixel. */
  get bytes(): number {
    return this.totalBytes;
  }

  get size(): number {
    return this.entries.size;
  }

  /**
   * Takes `bitmap` over as the texture of `key`, drawing `frame` of it; the cache closes the bitmap when the
   * texture goes. The texture is ready once uploaded (`isReady`, `onReady`). A key already held keeps its
   * texture and the new bitmap is closed.
   */
  add(key: string, bitmap: ImageBitmap, frame: PixelRect): Texture {
    if (this.destroyed) {
      bitmap.close();
      throw new Error('TesseraTextureCache: add after destroy');
    }
    const held = this.entries.get(key);
    if (held) {
      bitmap.close();
      return held.texture;
    }
    const source = new ImageSource({ resource: bitmap });
    // ImageSource forces collection on in its constructor; a collected tessera would re-upload from a closed bitmap.
    source.autoGarbageCollect = false;
    const texture = new Texture({ source, frame: new Rectangle(frame.x, frame.y, frame.width, frame.height) });
    const bytes = bitmap.width * bitmap.height * 4;
    this.entries.set(key, { texture, bitmap, bytes, ready: false, used: this.budget.stamp() });
    this.totalBytes += bytes;
    this.uploads.add(key);
    // Never the tessera just added: whoever asked for it pins it once it is drawn.
    this.budget.evict(this.member, key);
    return texture;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  /** Whether `key` has a texture that is uploaded and may be drawn. */
  isReady(key: string): boolean {
    return this.entries.get(key)?.ready ?? false;
  }

  /** The texture of `key`, marking it recently used; null when not cached. */
  get(key: string): Texture | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    entry.used = this.budget.stamp();
    return entry.texture;
  }

  /** Calls `listener` with each key whose texture became ready; returns the function that stops it. */
  onReady(listener: (key: string) => void): () => void {
    this.listeners.add(listener);
    return (): void => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Replaces the keys `owner` pins: pinned textures (those drawn or kept as fallbacks) are never evicted.
   * Pinned keys count as just used, and upload in the order given. Evicts what the budget no longer holds.
   */
  pin(owner: object, keys: Iterable<string>): void {
    const pinned = new Set(keys);
    this.pins.set(owner, pinned);
    for (const key of pinned) this.get(key);
    this.budget.evict();
  }

  unpin(owner: object): void {
    if (this.pins.delete(owner)) this.budget.evict();
  }

  /** Destroys the texture of `key` and closes its bitmap, pinned or not. */
  delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.uploads.delete(key);
    this.totalBytes -= entry.bytes;
    entry.texture.destroy(true);
    entry.bitmap.close();
  }

  /** Destroys every texture of the pyramid `pyramidKey` (see `tesseraTextureKey`), pinned or not. */
  deletePyramid(pyramidKey: string): void {
    const prefix = `${pyramidKey}/`;
    for (const key of [...this.entries.keys()]) if (key.startsWith(prefix)) this.delete(key);
  }

  /** Releases every texture and leaves the budget; the cache takes nothing more afterwards. */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.leave();
    for (const key of [...this.entries.keys()]) this.delete(key);
    this.pins.clear();
    this.listeners.clear();
  }

  private isPinned(key: string): boolean {
    for (const keys of this.pins.values()) if (keys.has(key)) return true;
    return false;
  }

  private *evictable(): Generator<{ key: string; used: number }> {
    for (const [key, { used }] of this.entries) if (!this.isPinned(key)) yield { key, used };
  }

  /** The keys waiting for their upload: pinned ones in pin order, then the rest. */
  private *waiting(): Generator<string> {
    const seen = new Set<string>();
    for (const keys of this.pins.values()) {
      for (const key of keys) {
        if (!this.uploads.has(key) || seen.has(key)) continue;
        seen.add(key);
        yield key;
      }
    }
    for (const key of this.uploads) if (!seen.has(key)) yield key;
  }

  private uploadOne(key: string): void {
    this.uploads.delete(key);
    const entry = this.entries.get(key);
    if (!entry) return;
    try {
      this.options.renderer?.texture.initSource(entry.texture.source);
      entry.ready = true;
    } catch (error) {
      // An error must not reach the ticker, which stops at one; the tessera counts as missing again.
      console.warn('[TesseraTextureCache] A tessera texture failed to upload:', error);
      this.delete(key);
    }
  }

  private uploaded(keys: string[]): void {
    this.options.requestRender();
    for (const key of keys) {
      if (!this.isReady(key)) continue;
      for (const listener of this.listeners) listener(key);
    }
  }
}
