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
  const extension = storedArtExtension(data, keptName);
  if (sameExtension(file.extension, extension)) {
    await app.vault.modifyBinary(file, data);
    return file.path;
  }
  const stem = file.path.slice(0, file.path.length - file.extension.length - 1);
  const path = app.vault.getAbstractFileByPath(`${stem}.${extension}`) ? `${stem}_${Date.now()}.${extension}` : `${stem}.${extension}`;
  const before = await app.vault.readBinary(file);
  await app.vault.modifyBinary(file, data);
  const from = file.path;
  try {
    await app.fileManager.renameFile(file, path);
  } catch (error) {
    // A rename may fail after it moved the file, while it updated links: the old bytes go back only under the old name.
    const unmoved = app.vault.getAbstractFileByPath(from);
    if (unmoved instanceof TFile) await app.vault.modifyBinary(unmoved, before);
    throw error;
  }
  return path;
}

/** Whether `existing` names the same format as `wanted`: `jpeg` a JPEG, `m4v` an MP4. */
function sameExtension(existing: string, wanted: string): boolean {
  const format = formatOf(existing);
  return format !== undefined && format.mime === formatOf(wanted)?.mime;
}
