import type { TFile, Vault } from 'obsidian';
import { decodeImage, imageMimeType } from '../../decodedImage';
import { MAX_TOKEN_TEXTURE_SIZE, stillArt, type LoadedArt } from './loadedArt';

/** Moving art of an image's bytes where they hold an animation that plays here; null for a still. */
export type AnimateImage = (bytes: ArrayBuffer) => Promise<LoadedArt | null>;

/**
 * An image of the vault: moving where `animate` plays it, else a still decoded once at the token
 * cap and read again when its file changes.
 */
export async function loadVaultImage(vault: Vault, file: TFile, animate?: AnimateImage): Promise<LoadedArt> {
  const bytes = await vault.readBinary(file);
  const animated = animate ? await animate(bytes) : null;
  if (animated) return animated;
  const decoded = await decodeImage(bytes, imageMimeType(file.extension), MAX_TOKEN_TEXTURE_SIZE);
  return { ...stillArt(decoded, file.path), reload: () => loadVaultImage(vault, file, animate) };
}
