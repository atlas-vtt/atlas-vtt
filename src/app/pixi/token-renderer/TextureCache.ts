import { Texture, type Application } from 'pixi.js';
import { App as ObsidianApp, TFile } from 'obsidian';
import { isResourceUrl, normalizeImagePath } from '../../utils/pathUtils';
import { takesExtension } from '../../utils/assetFormats';
import { deviceProfile } from '../../platform/deviceProfile';
import type { DeviceBudgets } from '../../platform/deviceBudgets';
import { maxTextureSide } from '../lighting/engine/gpu';
import { vaultVideoHolder } from '../video/viewVideos';
import type { MapVideoMode } from '../mosaicCanvas/video/mapVideoPlayback';
import type { ArtHold } from './art/artHold';
import { claim, letGo, type Holder } from './art/artHolder';
import { MAX_TOKEN_TEXTURE_SIZE, type LoadedArt } from './art/loadedArt';
import { drawPlaceholderArt } from './art/placeholderArt';
import { loadUrlArt, URL_PREFIXES } from './art/urlArt';
import { vaultMovingPictures, type MovingPictures } from './look/movingPictures';
import { loadVaultImage } from './art/vaultImageArt';
import { loadVideoStill, TokenVideos } from './art/vaultVideoArt';
import { AnimatedImage, decodesAnimatedImages } from './art/animatedImage';
import { isAnimatedImage } from '../../imageProcessing/animatedImages';
import { imageMimeType } from '../decodedImage';
import { requestRender } from '../RenderScheduler';
import { ArtFrameClock } from '../utils/artFrameClock';
import { DEFAULT_LIGHTING_QUALITY } from '../../lighting/lightingQuality';
import { SettingsService } from '../../services/SettingsService';

export interface TextureCacheOptions {
  /**
   * Whether art no token holds stays on the GPU until `evictUnused` destroys it. Without it, PIXI's
   * garbage collection unloads such art a minute after it was last drawn. Default: the device's budget.
   */
  idleArtOnGpu?: boolean;
  /** The largest token video and how many play at once. Default: the device's budget. */
  videos?: Pick<DeviceBudgets, 'tokenVideoBytes' | 'tokenVideosPlaying'>;
}

/**
 * Token art, loaded once per image or video and shared by every token that shows it.
 *
 * Every user holds the art it shows: `hold` takes a hold, its `release` drops it. Only
 * `evictUnused` destroys art, and never art that is held, so neither a token on the
 * map nor one still loading can end up with a destroyed texture.
 *
 * The cache also decides how long art stays on the GPU: held art is never unloaded by PIXI's
 * garbage collection, which drops a texture that was not drawn for a minute (a hidden token, a
 * token the players' view leaves out, a scene switched away from), so that showing it again
 * uploads it and builds its mipmaps anew in the frame that draws it.
 */
export class TextureCache {
  private readonly art = new Map<string, LoadedArt>();
  private readonly loading = new Map<string, Promise<LoadedArt | null>>();
  /** Who holds each art, with the frames each claimed of it. */
  private readonly holders = new Map<string, Set<Holder>>();
  /** Raised per art path by each change of its file: art opened from the file before a change gives way. */
  private readonly versions = new Map<string, number>();
  /** Raised by `destroyAll`: a load started before it frees what it brings. */
  private generation = 0;
  private readonly videos: TokenVideos;
  private readonly maxVideoBytes: number;
  private placeholder: Texture | null = null;
  private pixiApp: Application | null = null;
  /** The view's clock that moving art shows its frames on. */
  private frames: ArtFrameClock | null = null;
  private readonly idleArtOnGpu: boolean;
  /** Plays what moves of the looks in this view beside its token art. */
  readonly movingPictures: MovingPictures = vaultMovingPictures(this);

  constructor(private readonly obsApp: ObsidianApp, options: TextureCacheOptions = {}) {
    const { budgets } = deviceProfile();
    this.idleArtOnGpu = options.idleArtOnGpu ?? budgets.idleTokenArtOnGpu;
    const videos = options.videos ?? budgets;
    this.videos = new TokenVideos(videos.tokenVideosPlaying);
    this.maxVideoBytes = videos.tokenVideoBytes;
  }

  setPixiApp(app: Application): void {
    this.pixiApp = app;
    this.frames = new ArtFrameClock(app.ticker, () => this.artFps(), () => requestRender(app));
  }

  /** Frames a second moving art shows: the graphics' on this device, as the liquids and the weather move. */
  private artFps(): number {
    return (SettingsService.forApp(this.obsApp)?.getGraphicsQuality() ?? DEFAULT_LIGHTING_QUALITY).liquidFps;
  }

  /** Token videos play by the rule the view's animated map follows (`watchMapVideoPlayback`). */
  setMode(mode: MapVideoMode): void {
    this.videos.setMode(mode);
  }

  /** A hold on the art of `imagePath`; where it cannot be shown, it gives what `missing` gives, the placeholder by default. */
  hold(imagePath: string, missing: () => Texture = () => this.getPlaceholder()): ArtHold {
    if (!imagePath) return this.placeholderHold();
    const key = normalizeImagePath(imagePath);
    const holder: Holder = { seen: true, art: null, frames: null, replaced: null };
    // Held from the start, so art that finishes loading after an eviction pass is still held
    const holders = this.holders.get(key) ?? new Set<Holder>();
    holders.add(holder);
    this.holders.set(key, holders);
    const texture = this.load(key).then((loaded) => {
      // A reload may have replaced the art while this hold waited for it.
      const art = this.art.get(key) ?? loaded;
      if (art && this.holders.get(key)?.has(holder)) claim(holder, art);
      this.followHolds(key);
      return art?.texture ?? missing();
    });
    return {
      texture,
      get seen() {
        return holder.seen;
      },
      setSeen: (next) => {
        holder.seen = next;
        holder.frames?.setSeen(next);
      },
      onReplaced: (listener) => {
        holder.replaced = listener;
      },
      release: () => {
        const held = this.holders.get(key);
        if (!held?.delete(holder)) return;
        if (held.size === 0) this.holders.delete(key);
        holder.replaced = null;
        letGo(holder);
        this.followHolds(key);
      },
    };
  }

  /** Lets PIXI's garbage collection unload art only where no token holds it and the device keeps no idle art on the GPU. */
  private followHolds(key: string): void {
    const source = this.art.get(key)?.texture.source;
    if (source && !source.destroyed) source.autoGarbageCollect = !this.idleArtOnGpu && !this.holders.has(key);
  }

  evictUnused(keepImagePaths: Iterable<string>): void {
    const keep = new Set<string>();
    for (const path of keepImagePaths) if (path) keep.add(normalizeImagePath(path));
    for (const key of Array.from(this.art.keys())) if (!keep.has(key)) this.evict(key);
  }

  /** Destroys the art of `imagePath` unless it is held. */
  evict(imagePath: string): void {
    const key = normalizeImagePath(imagePath);
    if (this.holders.has(key)) return;
    this.art.get(key)?.destroy();
    this.art.delete(key);
  }

  destroyAll(): void {
    this.generation++;
    for (const art of this.art.values()) art.destroy();
    this.art.clear();
    this.loading.clear();
    this.holders.clear();
    this.placeholder?.destroy(true);
    this.placeholder = null;
  }

  /** The art of `key`, loaded once however many ask while it loads; null where it cannot be loaded, which the next hold tries again. */
  private load(key: string): Promise<LoadedArt | null> {
    const loaded = this.art.get(key);
    if (loaded) return Promise.resolve(loaded);
    const pending = this.loading.get(key);
    if (pending) return pending;
    const generation = this.generation;
    const loading = this.openCurrent(key).then(
      (art) => {
        if (generation !== this.generation) {
          art.destroy();
          return null;
        }
        this.loading.delete(key);
        this.art.set(key, art);
        return art;
      },
      (error: unknown) => {
        if (generation === this.generation) this.loading.delete(key);
        console.error(`[TextureCache] Failed to load texture: ${key}`, error);
        return null;
      },
    );
    this.loading.set(key, loading);
    return loading;
  }

  /** `open`, again while the file changed during it: a load that read the file before a change never becomes the art. */
  private async openCurrent(key: string): Promise<LoadedArt> {
    for (;;) {
      const version = this.versions.get(key);
      try {
        const art = await this.open(key);
        if (this.versions.get(key) === version) return art;
        art.destroy();
      } catch (error) {
        if (this.versions.get(key) === version) throw error;
      }
    }
  }

  /** Loads art by the kind of its source: a URL, a video of the vault, an image of the vault. */
  private open(key: string): Promise<LoadedArt> {
    if (isUrl(key)) return loadUrlArt(key);
    const file = this.obsApp.vault.getAbstractFileByPath(key);
    if (!(file instanceof TFile)) return Promise.reject(new Error(`File not found: ${key}`));
    if (takesExtension('token-video', file.extension)) return this.openVideo(file);
    return loadVaultImage(this.obsApp.vault, file, (bytes) => this.openAnimated(bytes, file));
  }

  /** An animated GIF, WebP or PNG plays as a video does where the browser decodes it frame by frame; elsewhere, and for a still, null. */
  private async openAnimated(bytes: ArrayBuffer, file: TFile): Promise<LoadedArt | null> {
    const pixi = this.pixiApp;
    const frames = this.frames;
    if (!pixi || !frames || !decodesAnimatedImages() || !isAnimatedImage(bytes)) return null;
    try {
      const clock = { ticker: pixi.ticker, frames };
      const animated = await AnimatedImage.open(bytes, imageMimeType(file.extension), MAX_TOKEN_TEXTURE_SIZE, clock, file.path);
      return animated && await this.videos.load(() => animated.hold(), () => MAX_TOKEN_TEXTURE_SIZE, file.path);
    } catch (error) {
      console.warn(`[TextureCache] ${file.path} shows its first frame only:`, error);
      return null;
    }
  }

  /** A video plays in the view; where it cannot, it shows its first frame. */
  private async openVideo(file: TFile): Promise<LoadedArt> {
    const pixi = this.pixiApp;
    const frames = this.frames;
    try {
      if (!pixi || !frames) throw new Error('No view to play it in.');
      if (file.stat.size > this.maxVideoBytes) throw new Error(`Larger than the ${this.maxVideoBytes} bytes a token video may hold here.`);
      return await this.videos.load(vaultVideoHolder(this.obsApp.vault, pixi, file, frames), () => maxTextureSide(pixi.renderer), file.path);
    } catch (error) {
      console.warn(`[TextureCache] ${file.path} shows its first frame only:`, error);
      return loadVideoStill(this.obsApp.vault, file);
    }
  }

  /**
   * Reads art of the vault whose file changed again, by the loader of the kind the file is now (a
   * still, an animated image, a video), into new art that every hold claims as it claimed the old:
   * its frames, seen or not. `show` puts the new texture on every sprite with the old one, and each
   * hold hears of it (`ArtHold.onReplaced`), before that is destroyed. Art still opening opens the changed file instead, and art that could not be
   * opened is opened again for the holds that wait for it. Returns false for art no one holds or not
   * of the vault, art still opening, when a newer change to the same file overtook this one, or when
   * the file cannot be read (a half-written file keeps the art it had).
   */
  async reload(imagePath: string, show: (texture: Texture) => void): Promise<boolean> {
    const key = normalizeImagePath(imagePath);
    if (isUrl(key) || !(this.art.has(key) || this.loading.has(key) || this.holders.has(key))) return false;
    const version = (this.versions.get(key) ?? 0) + 1;
    this.versions.set(key, version);
    const previous = this.art.get(key);
    if (!previous) return !this.loading.has(key) && this.holders.has(key) && this.showLoaded(key, await this.load(key), show);
    let next: LoadedArt;
    try {
      next = await this.open(key);
    } catch (error) {
      console.warn(`[TextureCache] Could not reload ${key}:`, error);
      return false;
    }
    // A newer reload read the file later, and eviction or a rebuild replaced the art
    if (this.versions.get(key) !== version || this.art.get(key) !== previous) {
      next.destroy();
      return false;
    }
    this.art.set(key, next);
    // Every hold lets go of the old frames before any claims the new, so the old and the new never play at once.
    for (const holder of this.holders.get(key) ?? []) letGo(holder);
    this.showLoaded(key, next, show);
    for (const holder of this.holders.get(key) ?? []) holder.replaced?.(next.texture);
    previous.destroy();
    return true;
  }

  /** Has every hold of `key` claim `art` and `show` put it on their sprites; false without art. */
  private showLoaded(key: string, art: LoadedArt | null, show: (texture: Texture) => void): boolean {
    if (!art) return false;
    for (const holder of this.holders.get(key) ?? []) claim(holder, art);
    this.followHolds(key);
    show(art.texture);
    return true;
  }

  private placeholderHold(): ArtHold {
    return { texture: Promise.resolve(this.getPlaceholder()), seen: true, setSeen: () => undefined, onReplaced: () => undefined, release: () => undefined };
  }

  /** The disc of tokens without art, drawn once per renderer. */
  private getPlaceholder(): Texture {
    if (!this.placeholder && this.pixiApp?.renderer) this.placeholder = drawPlaceholderArt();
    return this.placeholder ?? Texture.EMPTY;
  }
}

function isUrl(key: string): boolean {
  return isResourceUrl(key) || URL_PREFIXES.some((prefix) => key.startsWith(prefix));
}
