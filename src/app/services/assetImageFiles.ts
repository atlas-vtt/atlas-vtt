import { TFile, type App } from 'obsidian';
import { headerOf } from '../imageProcessing/imageDimensions';
import type { DerivedFormat } from '../imageProcessing/imageEncoder';
import { GLOBAL_ASSETS_DIR } from './assetPaths';

/**
 * The file extension for an image Atlas stores, read from its bytes: what imports keep (PNG, JPEG, a
 * token's animated GIF) or write (WebP, or PNG where the platform cannot encode WebP). Bytes it does
 * not know read as WebP.
 */
export function imageExtension(data: ArrayBuffer): 'png' | 'jpg' | 'gif' | 'webp' {
  const format = headerOf(new DataView(data))?.format;
  if (format === 'png') return 'png';
  if (format === 'jpeg') return 'jpg';
  if (format === 'gif') return 'gif';
  return 'webp';
}

/** The file extension of a derived picture (a thumbnail, a cover), read from its bytes: `png` for a PNG, else `webp`. */
export function derivedImageExtension(data: ArrayBuffer): DerivedFormat {
  return imageExtension(data) === 'png' ? 'png' : 'webp';
}

/** Writes a token or map image into Atlas' shared assets folder under a unique name and returns its path. */
export async function writeAssetImage(app: App, name: string, data: ArrayBuffer): Promise<string> {
  return writeAssetFile(app, name, data, imageExtension(data));
}

/** What `writeAssetFile` adds to a stored file's name to make it unique: `_<milliseconds>_<base-36 id>`. */
const STORED_NAME_SUFFIX = /_\d{10,}_[a-z0-9]{1,8}$/;

/**
 * The name an asset made from `fileName` starts with: without its extension and, for a file Atlas stored itself (picked
 * again from the vault), without the suffix that made it unique; underscores and dashes read as spaces.
 */
export function assetNameFromFileName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(STORED_NAME_SUFFIX, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Writes `data` as it is into Atlas' shared assets folder under a unique name with `extension`, and returns its path. */
export async function writeAssetFile(app: App, name: string, data: ArrayBuffer, extension: string): Promise<string> {
  if (!app.vault.getAbstractFileByPath(GLOBAL_ASSETS_DIR)) {
    await app.vault.createFolder(GLOBAL_ASSETS_DIR);
  }
  const safeName = name.replace(/[^a-zA-Z0-9]/g, '_');
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `${GLOBAL_ASSETS_DIR}/${safeName}_${suffix}.${extension}`;
  await app.vault.createBinary(path, data);
  return path;
}

/** Trashes image files written for an asset that could not be saved; a file the trash refuses stays, unlinked. */
export async function discardAssetFiles(app: App, paths: readonly (string | undefined)[]): Promise<void> {
  for (const path of paths) {
    const file = path ? app.vault.getAbstractFileByPath(path) : null;
    if (!(file instanceof TFile)) continue;
    try { await app.fileManager.trashFile(file); } catch { /* Leave the unlinked copy. */ }
  }
}
