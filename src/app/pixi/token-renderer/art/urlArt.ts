import { scaledToFit } from '../../decodedImage';
import { holdPicture } from '../look/lookPictures';
import { MAX_TOKEN_TEXTURE_SIZE, stillArt, type LoadedArt } from './loadedArt';

/** Image paths PIXI's `Assets` loads by URL instead of reading them from the vault, besides resource URLs (`isResourceUrl`). */
export const URL_PREFIXES = ['data:', 'blob:', 'http://', 'https://'];

/** Art PIXI's `Assets` loads by URL: kept as loaded where it fits, else on a texture of its own at the vault's cap. */
export async function loadUrlArt(url: string): Promise<LoadedArt> {
  const hold = holdPicture(url);
  await hold.settled;
  const asset = hold.texture;
  if (!asset) {
    hold.release();
    throw new Error(`Could not load ${url.slice(0, 80)}`);
  }
  const resource: unknown = asset.source.resource;
  const capped = resource instanceof ImageBitmap || resource instanceof HTMLImageElement || resource instanceof HTMLCanvasElement
    ? await scaledToFit(resource, MAX_TOKEN_TEXTURE_SIZE)
    : null;
  if (!capped) return { texture: asset, destroy: () => hold.release() };
  hold.release();
  return stillArt(capped, url);
}
