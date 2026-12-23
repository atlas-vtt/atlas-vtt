import { CanvasSource, Texture } from 'pixi.js';
import { loadAsset } from '../utils/assetLifecycle';
import { textureCanvas } from '../utils/textureCanvas';
import { IRON_RING_ID, shownBuiltInRing } from '../../tokenLooks/builtInRings';
import { lookSource } from '../../tokenLooks/lookSource';
import { UNTINTED_RING } from '../../tokenLooks/ringTint';
import type { ShownRing } from '../../tokenLooks/shownLook';

interface RingTextures {
  /** The ring without a colour. */
  bare: Texture;
  /** The ring a colour is multiplied into. */
  dyed: Texture;
}

// Loaded once per app session and picture, and shared by every token and preview that draws the ring.
const loadedRings = new Map<string, RingTextures>();
const pendingLoads = new Map<string, Promise<RingTextures | null>>();

const forTint = (rings: RingTextures, tint: number): Texture => (tint === UNTINTED_RING ? rings.bare : rings.dyed);

/** The ring the canvas draws around framed tokens: the default ring, iron where the default is none. */
function drawnRing(): { ring: ShownRing; url: string | null } {
  const ring = lookSource.defaultRing() ?? shownBuiltInRing(IRON_RING_ID)!;
  return { ring, url: lookSource.pictureUrl(ring.picture) };
}

/** The texture of the default ring drawn in `tint`, or null until it has loaded. */
export function loadedTokenRingTexture(tint: number = UNTINTED_RING): Texture | null {
  const { url } = drawnRing();
  const rings = url === null ? undefined : loadedRings.get(url);
  return rings ? forTint(rings, tint) : null;
}

/** Loads the default ring once; resolves to null when it cannot be loaded. */
export async function loadTokenRingTexture(tint: number = UNTINTED_RING): Promise<Texture | null> {
  const { ring, url } = drawnRing();
  if (url === null) return null;
  const rings = loadedRings.get(url) ?? await pendingRings(url, ring.id !== IRON_RING_ID);
  return rings && forTint(rings, tint);
}

function pendingRings(url: string, greyForColour: boolean): Promise<RingTextures | null> {
  const pending = pendingLoads.get(url) ?? loadRings(url, greyForColour).finally(() => pendingLoads.delete(url));
  pendingLoads.set(url, pending);
  return pending;
}

/** The iron ring is grey already: a colour multiplies into it as it is. */
async function loadRings(url: string, greyForColour: boolean): Promise<RingTextures | null> {
  try {
    const texture = await loadAsset<Texture>({
      src: url,
      parser: 'texture',
      data: {
        autoGenerateMipmaps: true,
        scaleMode: 'linear',
      },
    });
    if (!(texture instanceof Texture) || texture === Texture.EMPTY) return null;
    const rings = { bare: texture, dyed: greyForColour ? withoutColour(texture) : texture };
    loadedRings.set(url, rings);
    return rings;
  } catch (error) {
    console.error('[TokenRing] Failed to load the token ring texture:', error);
    return null;
  }
}

/**
 * The ring in greys, to multiply a colour into: brown under blue or violet comes out near black.
 * `token-portrait-look.scss` takes the colour out of a portrait's ring by the same blend.
 */
function withoutColour(ring: Texture): Texture {
  const { width, height } = ring.source;
  const picture = ring.source.resource as CanvasImageSource | undefined;
  const drawn = picture && textureCanvas(width, height);
  if (!drawn) return ring;
  const { canvas, context } = drawn;
  context.drawImage(picture, 0, 0, width, height);
  context.globalCompositeOperation = 'saturation';
  context.fillStyle = '#808080';
  context.fillRect(0, 0, width, height);
  // The grey also filled what the ring leaves empty.
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(picture, 0, 0, width, height);
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' }) });
}
