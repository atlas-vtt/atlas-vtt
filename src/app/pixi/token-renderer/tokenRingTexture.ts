import { CanvasSource, Texture } from 'pixi.js';
import { loadAsset } from '../utils/assetLifecycle';
import { textureCanvas } from '../utils/textureCanvas';
import { TOKEN_RINGS, tokenRingStyle, UNTINTED_RING, type TokenRingStyle } from './tokenRingStyle';

interface RingTextures {
  /** The ring without a colour. */
  bare: Texture;
  /** The ring a colour is multiplied into. */
  dyed: Texture;
}

// Loaded once per app session and shared by every token and preview that draws a ring.
const loadedRings = new Map<TokenRingStyle, RingTextures>();
const pendingLoads = new Map<TokenRingStyle, Promise<RingTextures | null>>();

const forTint = (rings: RingTextures, tint: number): Texture => (tint === UNTINTED_RING ? rings.bare : rings.dyed);

/** The texture of a ring drawn in `tint`, of the kind the GM chose, or null until it has loaded. */
export function loadedTokenRingTexture(tint: number = UNTINTED_RING): Texture | null {
  const rings = loadedRings.get(tokenRingStyle());
  return rings ? forTint(rings, tint) : null;
}

/** Loads the ring of the kind the GM chose once; resolves to null when it cannot be loaded. */
export async function loadTokenRingTexture(tint: number = UNTINTED_RING): Promise<Texture | null> {
  const style = tokenRingStyle();
  const rings = loadedRings.get(style) ?? await pendingRings(style);
  return rings && forTint(rings, tint);
}

function pendingRings(style: TokenRingStyle): Promise<RingTextures | null> {
  const pending = pendingLoads.get(style) ?? loadRings(style).finally(() => pendingLoads.delete(style));
  pendingLoads.set(style, pending);
  return pending;
}

async function loadRings(style: TokenRingStyle): Promise<RingTextures | null> {
  try {
    const texture = await loadAsset<Texture>({
      src: TOKEN_RINGS[style].picture,
      parser: 'texture',
      data: {
        autoGenerateMipmaps: true,
        scaleMode: 'linear',
      },
    });
    if (!(texture instanceof Texture) || texture === Texture.EMPTY) return null;
    const rings = { bare: texture, dyed: TOKEN_RINGS[style].wooden ? withoutColour(texture) : texture };
    loadedRings.set(style, rings);
    return rings;
  } catch (error) {
    console.error('[TokenRing] Failed to load the token ring texture:', error);
    return null;
  }
}

/**
 * The ring in greys, to multiply a colour into: brown under blue or violet comes out near black.
 * `wood-token-rings.scss` takes the colour out of a portrait's ring by the same blend.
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
