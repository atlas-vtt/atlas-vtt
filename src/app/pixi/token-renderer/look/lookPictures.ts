import { CanvasSource, Texture } from 'pixi.js';
import { loadAsset, unloadAsset } from '../../utils/assetLifecycle';
import { textureCanvas } from '../../utils/textureCanvas';
import { IRON_RING_ID } from '../../../tokenLooks/builtInRings';
import { UNTINTED_RING } from '../../../tokenLooks/ringTint';
import type { ShownRing } from '../../../tokenLooks/shownLook';

/** A hold on one picture of a look: shared by every token that shows it, let go of by each. */
export interface PictureHold {
  /** The picture, or null while it loads and where it failed. */
  readonly texture: Texture | null;
  readonly failed: boolean;
  /** Settles once the picture has loaded or failed. */
  readonly settled: Promise<void>;
  /** The picture in greys, for a colour to be multiplied into: a brown ring under blue comes out near black. */
  dyed(): Texture | null;
  release(): void;
}

interface Picture {
  holds: number;
  texture: Texture | null;
  failed: boolean;
  /** Whether its load has ended: until then the entry stays, held or not, since PIXI hands a second load of the URL the same texture. */
  done: boolean;
  settled: Promise<void>;
  grey: Texture | null;
}

const pictures = new Map<string, Picture>();

function load(url: string, picture: Picture): Promise<void> {
  return loadAsset<Texture>({ src: url, parser: 'texture', data: { autoGenerateMipmaps: true, scaleMode: 'linear' } })
    .then((texture) => {
      if (!(texture instanceof Texture) || texture === Texture.EMPTY) throw new Error('not a picture');
      picture.texture = texture;
    })
    .catch((error: unknown) => {
      console.warn(`[Pictures] A picture could not be loaded (${url.slice(0, 80)}):`, error);
      picture.failed = true;
    })
    .finally(() => {
      picture.done = true;
      if (picture.holds === 0) forget(url, picture);
    });
}

/** Unloads a picture nobody holds any more. */
function forget(url: string, picture: Picture): void {
  if (pictures.get(url) !== picture) return;
  pictures.delete(url);
  if (picture.grey !== picture.texture) picture.grey?.destroy(true);
  if (picture.texture) void unloadAsset(url);
}

/**
 * The picture at `url`, loaded once and shared by everything that shows it: rings, backgrounds, whole art and effects,
 * plugins' overlays, previews, token art by address. It is unloaded once the last hold on it is let go of. PIXI's
 * `Assets` hands every load of an address the same texture, so an unload by one user would destroy what all the others
 * draw: whatever draws a picture of an address holds it here for as long as it draws it.
 */
export function holdPicture(url: string): PictureHold {
  let picture = pictures.get(url);
  if (!picture) {
    const made: Picture = { holds: 0, texture: null, failed: false, done: false, settled: Promise.resolve(), grey: null };
    made.settled = load(url, made);
    pictures.set(url, made);
    picture = made;
  }
  picture.holds++;
  const held = picture;
  let released = false;
  return {
    get texture() { return held.texture; },
    get failed() { return held.failed; },
    settled: held.settled,
    dyed: () => {
      if (!held.texture) return null;
      held.grey ??= withoutColour(held.texture);
      return held.grey;
    },
    release: () => {
      if (released) return;
      released = true;
      if (--held.holds === 0 && held.done) forget(url, held);
    },
  };
}

/** A hold on the picture at `url` where it has loaded already; null, starting no load, where it has not. */
export function holdLoadedPicture(url: string): PictureHold | null {
  return pictures.get(url)?.texture ? holdPicture(url) : null;
}

/** A ring's picture in `tint`: the iron ring is grey already, any other is dyed from its grey copy. */
export function ringTexture(ring: ShownRing, hold: PictureHold, tint: number): Texture | null {
  return tint === UNTINTED_RING || ring.id === IRON_RING_ID ? hold.texture : hold.dyed();
}

/** How many pictures are held now, for tests that hold the cache to letting go. */
export function heldPictureCount(): number {
  return pictures.size;
}

/**
 * `picture` in greys, keeping its light and dark: a colour multiplied into it keeps its own proportions.
 * `token-portrait-look.scss` takes the colour out of a portrait's ring by the same blend.
 */
function withoutColour(picture: Texture): Texture {
  const { width, height } = picture.source;
  const resource = picture.source.resource as CanvasImageSource | undefined;
  const drawn = resource && textureCanvas(width, height);
  if (!drawn) return picture;
  const { canvas, context } = drawn;
  context.drawImage(resource, 0, 0, width, height);
  context.globalCompositeOperation = 'saturation';
  context.fillStyle = '#808080';
  context.fillRect(0, 0, width, height);
  // The grey also filled what the picture leaves empty.
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(resource, 0, 0, width, height);
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' }) });
}
