import { TFile, type App } from 'obsidian';
import { storedArtExtension } from '../../../../services/assetImageFiles';
import { formatOf } from '../../../../utils/assetFormats';
import { vaultImageFile } from './vaultImageFile';
import type { EditTokenInput } from './types';

/** The edited token's image as an upload, so an edit without a new image can crop it. */
export async function storedImageFile(app: App, editToken: EditTokenInput): Promise<File> {
  const file = editToken.imagePath ? app.vault.getAbstractFileByPath(editToken.imagePath) : null;
  if (!(file instanceof TFile)) throw new Error(`The image of ${editToken.name} no longer exists, so it cannot be cropped.`);
  return vaultImageFile(app, file);
}

/** The largest stored art whose old bytes are kept to be put back: above it (a video map) they would double what the edit holds in memory. */
const RESTORED_BYTES = 64 * 1024 * 1024;

/**
 * Writes an edited token's or map's new image over its stored one and returns the path, or
 * null when it has no image in the vault. A new file would leave the old one in the
 * collection's tokens folder, where the vault check adopts it as a second token;
 * overwriting also updates the token wherever it is placed. A file whose extension does not
 * name the new art's format (a still replaced by a video) is renamed after the write, which
 * references follow like any rename. Never before it: a placed token follows the rename at once
 * and opens the file by its new name, which must not hold the old bytes then. A rename that
 * fails puts the old bytes back, so the old name never keeps art its extension does not name.
 * `keptName` is the name of the file whose bytes `data` are, where they were kept as they came.
 */
export async function overwriteStoredImage(app: App, imagePath: string | undefined, data: ArrayBuffer, keptName?: string): Promise<string | null> {
  const file = imagePath ? app.vault.getAbstractFileByPath(imagePath) : null;
  if (!(file instanceof TFile)) return null;
  // Read before the first wait: a rename changes the path of this very handle.
  const from = file.path;
  const extension = storedArtExtension(data, keptName);
  if (sameExtension(file.extension, extension)) {
    await app.vault.modifyBinary(file, data);
    return from;
  }
  const stem = from.slice(0, from.length - file.extension.length - 1);
  const path = app.vault.getAbstractFileByPath(`${stem}.${extension}`) ? `${stem}_${Date.now()}.${extension}` : `${stem}.${extension}`;
  const before = file.stat.size <= RESTORED_BYTES ? await app.vault.readBinary(file) : null;
  await app.vault.modifyBinary(file, data);
  try {
    await app.fileManager.renameFile(file, path);
  } catch (error) {
    const unmoved = app.vault.getAbstractFileByPath(from);
    if (!(unmoved instanceof TFile)) {
      if (!(app.vault.getAbstractFileByPath(path) instanceof TFile)) throw error;
      // The rename moved the file and failed after it, while it updated links: the art is stored.
      console.error(`[TokenCreator] ${from} was renamed to ${path}, but not everything that names it could follow:`, error);
      return path;
    }
    try {
      if (before) await app.vault.modifyBinary(unmoved, before);
    } catch { /* The rename's error is the one to report. */ }
    throw error;
  }
  return path;
}

/** Whether `existing` names the same format as `wanted`: `jpeg` a JPEG, `m4v` an MP4. */
function sameExtension(existing: string, wanted: string): boolean {
  const format = formatOf(existing);
  return format !== undefined && format.mime === formatOf(wanted)?.mime;
}
