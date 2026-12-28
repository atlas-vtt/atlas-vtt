import type { App, TFile } from 'obsidian';
import type { ThumbnailCacheLimits } from './vaultImageThumbnailCache';
import { thumbnailPixels } from './thumbnailPixels';
import { VaultThumbnailStore } from './vaultThumbnailStore';

export interface VaultThumbnailLoadOptions {
  /** Priority rank: 0 is in view, higher numbers are further into overscan. */
  rank?: number | undefined;
  /** Its longer side in pixels, as `thumbnailPixels` said when it was asked for. */
  pixels?: number;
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
  hold(file: TFile, pixels = thumbnailPixels()): () => void { return this.store.hold(file, pixels); }

  /** The thumbnail made already; undefined where none is. */
  peek(file: TFile, pixels = thumbnailPixels()): string | undefined { return this.store.peek(file, pixels); }

  /** The thumbnail's URL, or null when cancelled or when the image cannot be read. */
  load(file: TFile, signal?: AbortSignal, options?: VaultThumbnailLoadOptions): Promise<string | null> {
    return this.store.load(file, options?.pixels ?? thumbnailPixels(), options?.rank ?? 0, signal ? [this.controller.signal, signal] : [this.controller.signal]);
  }

  /** Brings one being waited for forward; never back, since another row may wait for the same one. */
  reprioritize(file: TFile, rank: number, pixels = thumbnailPixels()): void { this.store.reprioritize(file, pixels, rank); }

  /** Cancels pending work started by this instance; completed thumbnails remain in the bounded cache. */
  dispose(): void { this.controller.abort(); }
}
