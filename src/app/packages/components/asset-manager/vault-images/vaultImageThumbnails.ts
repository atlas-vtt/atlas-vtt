import type { App, TFile } from 'obsidian';
import type { ThumbnailCacheLimits } from './vaultImageThumbnailCache';
import { VaultThumbnailStore } from './vaultThumbnailStore';

/** Sharp in a card of the grid (~100–180px wide) at 1×, scaled up with display density to 384px at 2×. */
const BASE_THUMBNAIL_SIZE = 192;
const MAX_THUMBNAIL_SIZE = 384;

export interface VaultThumbnailLoadOptions {
  /** Priority rank: 0 is in view, higher numbers are further into overscan. */
  rank?: number | undefined;
}

function thumbnailSize(): number {
  const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
  return Math.min(MAX_THUMBNAIL_SIZE, Math.max(BASE_THUMBNAIL_SIZE, Math.ceil(BASE_THUMBNAIL_SIZE * dpr)));
}

let storesByApp = new WeakMap<App, VaultThumbnailStore>();
const liveStores = new Set<VaultThumbnailStore>();

function storeFor(app: App): VaultThumbnailStore {
  let store = storesByApp.get(app);
  if (!store) { store = new VaultThumbnailStore(app); storesByApp.set(app, store); liveStores.add(store); }
  return store;
}

/** Gives every thumbnail back and stops what is being made; called when the plugin unloads. */
export function clearVaultImageThumbnails(): void {
  for (const store of liveStores) store.clear();
  liveStores.clear();
  storesByApp = new WeakMap();
}

/**
 * Small thumbnails of vault images, made in the image workers on demand and kept
 * in a bounded LRU cache across reopenings until plugin unload. Pending requests
 * are prioritized (in-view first, largest files first) and cancelled when aborted
 * if no other caller still waits for them.
 */
export class VaultImageThumbnails {
  private readonly controller = new AbortController();
  private readonly store: VaultThumbnailStore;

  constructor(app: App, limits?: ThumbnailCacheLimits) {
    this.store = limits ? new VaultThumbnailStore(app, limits) : storeFor(app);
  }

  /** Keeps `file`'s thumbnail while it is shown, whatever else the cache takes in; returns what lets go of it. */
  hold(file: TFile): () => void { return this.store.hold(file, thumbnailSize()); }

  /** The thumbnail made already; undefined where none is. */
  peek(file: TFile): string | undefined { return this.store.peek(file, thumbnailSize()); }

  /** The thumbnail's URL, or null when cancelled or when the image cannot be read. */
  load(file: TFile, signal?: AbortSignal, options?: VaultThumbnailLoadOptions): Promise<string | null> {
    return this.store.load(file, thumbnailSize(), options?.rank ?? 0, signal ? [this.controller.signal, signal] : [this.controller.signal]);
  }

  reprioritize(file: TFile, rank: number): void { this.store.reprioritize(file, thumbnailSize(), rank); }

  /** Cancels pending work started by this instance; completed thumbnails remain in the bounded cache. */
  dispose(): void { this.controller.abort(); }
}
