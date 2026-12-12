import { isRecord } from '../utils/guards';

/** How a picture lies on the map as fog: stretched over the map's rectangle, or repeated at `scale` of its own size. */
export type FogPictureFit = { readonly mode: 'stretch' } | { readonly mode: 'tile'; readonly scale: number };

/** What the fog looks like where it covers: plain, or a picture of the vault, anchored to the map. */
export type FogLook = { readonly kind: 'plain' } | { readonly kind: 'picture'; readonly path: string; readonly fit: FogPictureFit };

export const PLAIN_FOG_LOOK: FogLook = Object.freeze({ kind: 'plain' });

/** The longest side a fog picture is read at: a stretched one spans the map, a tiled one repeats. */
export const FOG_PICTURE_SIDE = 4096;

/** The smallest and largest scale a tiled picture takes. */
export const FOG_TILE_SCALES = { min: 0.1, max: 4 } as const;

/** A tiled picture's scale until the GM sets one: its own size on the map. */
const DEFAULT_TILE_SCALE = 1;

export const STRETCHED: FogPictureFit = Object.freeze({ mode: 'stretch' });
export const TILED: FogPictureFit = Object.freeze({ mode: 'tile', scale: DEFAULT_TILE_SCALE });

/** What a scene's file holds: nothing for plain fog, so files of scenes without a picture stay as they were. */
interface StoredFogLook {
  readonly picture: string;
  readonly fit: 'stretch' | 'tile';
  readonly scale?: number;
}

/** A tiled picture's scale within its limits; anything else is its own size. */
export function clampTileScale(scale: unknown): number {
  if (typeof scale !== 'number' || !Number.isFinite(scale)) return DEFAULT_TILE_SCALE;
  return Math.min(FOG_TILE_SCALES.max, Math.max(FOG_TILE_SCALES.min, scale));
}

/** The look as a scene's file holds it; anything Atlas cannot use reads as plain fog. */
export function readFogLook(stored: unknown): FogLook {
  if (!isRecord(stored)) return PLAIN_FOG_LOOK;
  const { picture, fit, scale } = stored;
  if (typeof picture !== 'string' || picture.trim() === '') return PLAIN_FOG_LOOK;
  return { kind: 'picture', path: picture, fit: fit === 'tile' ? { mode: 'tile', scale: clampTileScale(scale) } : STRETCHED };
}

const forFile = new WeakMap<FogLook, StoredFogLook>();

/**
 * The look as a scene's file holds it: left out for plain fog. The same object for as long as the
 * look is, so a save of a scene whose look stayed compares equal.
 */
export function fogLookForFile(look: FogLook): StoredFogLook | undefined {
  if (look.kind === 'plain') return undefined;
  const known = forFile.get(look);
  if (known) return known;
  const stored: StoredFogLook = look.fit.mode === 'tile' ? { picture: look.path, fit: 'tile', scale: look.fit.scale } : { picture: look.path, fit: 'stretch' };
  forFile.set(look, stored);
  return stored;
}

/** The look the fog takes: a picture whose file is no longer in the vault is plain fog. */
export function shownFogLook(look: FogLook, exists: (path: string) => boolean): FogLook {
  return look.kind === 'picture' && !exists(look.path) ? PLAIN_FOG_LOOK : look;
}

export function sameFogLook(a: FogLook, b: FogLook): boolean {
  if (a.kind === 'plain' || b.kind === 'plain') return a.kind === b.kind;
  const sameFit = a.fit.mode === 'stretch' ? b.fit.mode === 'stretch' : b.fit.mode === 'tile' && a.fit.scale === b.fit.scale;
  return a.path === b.path && sameFit;
}
