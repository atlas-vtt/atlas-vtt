import type { App, TFile } from 'obsidian';
import { extensionOf, formatOf, takesExtension } from '../utils/assetFormats';
import { videoPosterBlob } from '../pixi/mosaicCanvas/video/videoPoster';
import { videoFileKey } from '../pixi/video/viewVideos';

/**
 * The first frames of token videos, for what shows art as an image (`<img>`, a canvas picture),
 * which cannot show a video: taken once per file content and session, one at a time (each takes a
 * video player of its own, of which a browser has few), held as object URLs until the file changes.
 */
interface Stills {
  readonly taking: Map<string, Promise<string | null>>;
  readonly taken: Map<string, string | null>;
  /** The key and URL each path's still was last taken under, so a changed file frees the old one. */
  readonly byPath: Map<string, { key: string; url: string | null }>;
  readonly listeners: Set<() => void>;
  last: Promise<unknown>;
  /** Stills taken so far. */
  version: number;
}

const STILLS = new WeakMap<App, Stills>();

function stillsOf(app: App): Stills {
  let stills = STILLS.get(app);
  if (!stills) {
    stills = { taking: new Map(), taken: new Map(), byPath: new Map(), listeners: new Set(), last: Promise.resolve(), version: 0 };
    STILLS.set(app, stills);
  }
  return stills;
}

/** Whether a path names art that is a video, which an `<img>` shows as a broken image. */
export function isVideoArt(path: string): boolean {
  return takesExtension('token-video', extensionOf(path));
}

/** The still of `file`, a video, taken now unless it was; null where it cannot be. */
function take(app: App, file: TFile): Promise<string | null> {
  const stills = stillsOf(app);
  const key = videoFileKey(file);
  const pending = stills.taking.get(key);
  if (pending) return pending;
  const run = async (): Promise<string | null> => {
    try {
      const poster = await videoPosterBlob(await app.vault.readBinary(file), formatOf(file.extension)?.mime ?? 'video/mp4');
      return URL.createObjectURL(poster);
    } catch (error) {
      console.warn(`[artStills] No still could be taken of ${file.path}:`, error);
      return null;
    }
  };
  const taking = stills.last.then(run, run).then((url) => {
    const previous = stills.byPath.get(file.path);
    if (previous && previous.key !== key) {
      stills.taking.delete(previous.key);
      stills.taken.delete(previous.key);
      if (previous.url) URL.revokeObjectURL(previous.url);
    }
    stills.byPath.set(file.path, { key, url });
    stills.taken.set(key, url);
    stills.version++;
    for (const listener of stills.listeners) listener();
    return url;
  });
  stills.last = taking;
  stills.taking.set(key, taking);
  return taking;
}

/**
 * Where an `<img>` shows the art of the vault file `file`: the file itself for an image; for a
 * video its first frame once taken, null until then (`onArtStill` tells when) or where it cannot be.
 */
export function artSrc(app: App, file: TFile): string | null {
  if (!isVideoArt(file.path)) return app.vault.getResourcePath(file);
  const taken = stillsOf(app).taken.get(videoFileKey(file));
  if (taken !== undefined) return taken;
  void take(app, file);
  return null;
}

/** `artSrc`, waiting for a video's first frame. */
export function whenArtSrc(app: App, file: TFile): Promise<string | null> {
  return isVideoArt(file.path) ? take(app, file) : Promise.resolve(app.vault.getResourcePath(file));
}

/** How many stills were taken: it changes whenever one was. */
export function artStillsTaken(app: App): number {
  return stillsOf(app).version;
}

/** Calls `listener` whenever a still was taken; returns what stops it. */
export function onArtStill(app: App, listener: () => void): () => void {
  const { listeners } = stillsOf(app);
  listeners.add(listener);
  return () => listeners.delete(listener);
}
