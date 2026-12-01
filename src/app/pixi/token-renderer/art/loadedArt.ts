import { Texture } from 'pixi.js';
import { decodedSource, type DecodedImage } from '../../decodedImage';

/**
 * Longest edge of a token texture. Tokens render at roughly one grid cell, so
 * detail beyond this is never visible and only costs GPU memory and upload time.
 */
export const MAX_TOKEN_TEXTURE_SIZE = 1024;

/** One holder's claim on the frames of moving art. */
export interface ArtFrames {
  /** Whether the holder is seen; moving art plays only while a holder that wants it is seen. */
  setSeen(seen: boolean): void;
  /** Lets go. Once only. */
  release(): void;
}

/** Token art loaded from one source, held by the cache for every token that shows it. */
export interface LoadedArt {
  readonly texture: Texture;
  /** A claim of one holder, seen or not, on the art's frames; only moving art has frames. */
  frames?(seen: boolean): ArtFrames;
  /** The art read again from its changed file; only art read from the vault in a form that changes in place has it. Rejects where the file cannot be decoded. */
  reload?(): Promise<LoadedArt>;
  /** Frees the art, its texture included, and every claim on its frames. */
  destroy(): void;
}

/** Still art on a texture of its own, which its destroy frees with the bitmap behind it. */
export function stillArt(decoded: DecodedImage, label: string): LoadedArt {
  const texture = new Texture({ source: decodedSource(decoded, { autoGenerateMipmaps: true, scaleMode: 'linear', label }), label });
  return {
    texture,
    destroy: () => {
      texture.destroy(true);
      if (decoded instanceof ImageBitmap) decoded.close();
    },
  };
}
