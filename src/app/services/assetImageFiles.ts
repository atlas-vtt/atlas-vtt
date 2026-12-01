import { TFile, type App } from 'obsidian';
import { headerOf } from '../imageProcessing/imageDimensions';
import type { DerivedFormat } from '../imageProcessing/imageEncoder';
import { extensionOf, formatOf } from '../utils/assetFormats';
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

/** AVIF and HEIF pictures share MP4's boxes: these brands in its `ftyp` box name a picture, not a video. */
const PICTURE_BRANDS: ReadonlySet<string> = new Set(['avif', 'avis', 'heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

/** A WebM's EBML header, or an MP4's (and an M4V's) `ftyp` box: the videos token art and animated maps play. */
function videoExtension(data: ArrayBuffer): 'webm' | 'mp4' | null {
  const bytes = new Uint8Array(data, 0, Math.min(12, data.byteLength));
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  const ascii = (from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(4, 8) === 'ftyp' && !PICTURE_BRANDS.has(ascii(8, 12))) return 'mp4';
  return null;
}

/**
 * The extension token art or a map is stored under, read from its bytes: a video's, else an image's (`imageExtension`).
 * The loaders pick a decoder by the extension, so a kept video under an image's name would never play.
 * Bytes that name no format keep the video extension of `keptName`, the name of a file kept as it is:
 * an MP4 may start with another box than `ftyp`, and read as WebP it would never show.
 */
export function storedArtExtension(data: ArrayBuffer, keptName?: string): ReturnType<typeof imageExtension> | 'webm' | 'mp4' {
  const video = videoExtension(data);
  if (video) return video;
  if (keptName && !headerOf(new DataView(data))) {
    const mime = formatOf(extensionOf(keptName))?.mime;
    if (mime === 'video/webm') return 'webm';
    if (mime === 'video/mp4') return 'mp4';
  }
  return imageExtension(data);
}

/**
 * Writes token art or a map (a still, an animated image, a video) into Atlas' shared assets folder under a unique name
 * and returns its path. `keptName` is the name of the file whose bytes these are, where they were kept as they came.
 */
export async function writeAssetImage(app: App, name: string, data: ArrayBuffer, keptName?: string): Promise<string> {
  return writeAssetFile(app, name, data, storedArtExtension(data, keptName));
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
async function writeAssetFile(app: App, name: string, data: ArrayBuffer, extension: string): Promise<string> {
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
