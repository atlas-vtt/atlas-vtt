import type { Texture } from 'pixi.js';
import { loadAsset, unloadAsset } from '../../utils/assetLifecycle';
import { scaledToFit } from '../../decodedImage';
import { MAX_TOKEN_TEXTURE_SIZE, stillArt, type LoadedArt } from './loadedArt';

/** Image paths PIXI's `Assets` loads by URL instead of reading them from the vault, besides resource URLs (`isResourceUrl`). */
export const URL_PREFIXES = ['data:', 'blob:', 'http://', 'https://'];

/** Art PIXI's `Assets` loads by URL: kept as loaded where it fits, else on a texture of its own at the vault's cap. */
export async function loadUrlArt(url: string): Promise<LoadedArt> {
  const asset = await loadAsset<Texture>({
    src: url,
    parser: 'texture',
    data: { autoGenerateMipmaps: true, scaleMode: 'linear' },
  });
  const resource: unknown = asset.source.resource;
  const capped = resource instanceof ImageBitmap || resource instanceof HTMLImageElement || resource instanceof HTMLCanvasElement
    ? await scaledToFit(resource, MAX_TOKEN_TEXTURE_SIZE)
    : null;
  // Assets owns the texture it loaded; unloading destroys it and its source.
  if (!capped) return { texture: asset, destroy: () => void unloadAsset(url) };
  void unloadAsset(url);
  return stillArt(capped, url);
}
