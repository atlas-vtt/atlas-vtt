import { TFile, type App } from 'obsidian';
import { vaultImageFile } from './vaultImageFile';
import type { EditTokenInput } from './types';

/** The edited token's image as an upload, so an edit without a new image can crop it. */
export async function storedImageFile(app: App, editToken: EditTokenInput): Promise<File> {
  const file = editToken.imagePath ? app.vault.getAbstractFileByPath(editToken.imagePath) : null;
  if (!(file instanceof TFile)) throw new Error(`The image of ${editToken.name} no longer exists, so it cannot be cropped.`);
  return vaultImageFile(app, file);
}
