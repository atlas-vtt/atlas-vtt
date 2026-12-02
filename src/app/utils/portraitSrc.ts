import type { App } from 'obsidian';
import { isResourceUrl } from './pathUtils';
import { artSrc, isVideoArt } from '../services/artStills';

/**
 * The address a portrait's image is shown from: a URL as it is, a vault path as its resource URL, a
 * video's first frame once taken (`artSrc`); null for none.
 */
export function portraitSrc(app: App, imagePath: string): string | null {
  if (!imagePath) return null;
  if (/^(?:https?:|data:|blob:)/.test(imagePath) || isResourceUrl(imagePath)) return imagePath;
  const video = isVideoArt(imagePath) ? app.vault.getFileByPath(imagePath) : null;
  return video ? artSrc(app, video) : app.vault.adapter.getResourcePath(imagePath);
}
