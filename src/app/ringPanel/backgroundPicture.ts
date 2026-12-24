import { TFile, type App } from 'obsidian';
import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import { IMAGE_PRESETS, optimizeImage } from '../imageProcessing/imageProcessing';
import { storedArtExtension } from '../services/assetImageFiles';
import { writeLookPicture } from '../services/storedArt';
import { t } from '../i18n';
import { showNotice } from '../ui/notice';
import { pickVaultPicture } from '../ui/vaultPicturePicker';
import { runInBackground } from '../utils/backgroundTask';
import { trashVaultItems } from '../utils/trashVaultItem';
import { HeldPictureStore, holdPicture } from './heldPictures';
import type { TokenLook } from '../tokenLooks/lookTypes';
import { pickFiles } from './pickFiles';

/** A background is never shown larger than a token's whole art. */
const BACKGROUND_PRESET = { maxWidth: 1024, maxHeight: 1024, quality: IMAGE_PRESETS.token.quality };

/** A background picture from the computer as stored, converted like token art, and the name it is stored under. */
export async function backgroundPicture(file: File): Promise<{ name: string; bytes: ArrayBuffer }> {
  const { image } = await optimizeImage(file, BACKGROUND_PRESET);
  return { name: file.name.replace(/\.[^.]+$/, ''), bytes: await image.arrayBuffer() };
}

/** Stores a picture from the computer as a background in Atlas's assets folder, converted like token art; returns its path. */
export async function storeBackgroundPicture(app: App, file: File): Promise<string> {
  const { name, bytes } = await backgroundPicture(file);
  return writeLookPicture(app, name, bytes, storedArtExtension(bytes));
}

/** Stores a picture a plugin made for the token `name` in Atlas's assets folder, as it is; returns its path. */
export async function storePluginPicture(app: App, file: File, name: string): Promise<string> {
  return writeLookPicture(app, name, await file.arrayBuffer(), file.name.slice(file.name.lastIndexOf('.') + 1));
}

/** Trashes files a save wrote for a record that was not saved: they belong to nothing. */
export async function takeBack(app: App, written: readonly string[]): Promise<void> {
  const files = written.flatMap((path) => {
    const file = app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? [file] : [];
  });
  await trashVaultItems(app, files, (file, error) => {
    if (error) console.error('[Atlas] Could not take back a picture of a save that failed:', file.path, error);
  });
}

/**
 * `look` with the pictures the panel held stored as backgrounds are, as a dialog saves a placed token. Where one
 * cannot be stored, those stored before it are taken back and the error reaches the caller.
 */
export async function storeHeldPictures<T extends TokenLook | undefined>(app: App, look: T): Promise<T> {
  const written: string[] = [];
  const kept = async (path: Promise<string>): Promise<string> => {
    written.push(await path);
    return path;
  };
  try {
    return await new HeldPictureStore({ background: (file) => kept(storeBackgroundPicture(app, file)), asItIs: (file, name) => kept(storePluginPicture(app, file, name)) }).look(look, 'token');
  } catch (error) {
    await takeBack(app, written);
    throw error;
  }
}

/**
 * Where a background picture comes from: the vault, or the computer. One from the computer is stored at once, or,
 * where the panel's host saves later (`hold`), held until then (`holdPicture`).
 */
export function backgroundPictureEntries(app: App, onPicture: (path: string) => void, hold = false): ContextMenuEntry[] {
  return [
    {
      type: 'item', label: t('ringPanel.fromVault'), icon: 'folder-open',
      onClick: () => pickVaultPicture(app, { placeholder: t('ringPanel.pickBackground'), none: t('fog.noPictures') }, onPicture),
    },
    {
      type: 'item', label: t('ringPanel.fromComputer'), icon: 'upload',
      onClick: () => pickFiles(activeDocument, { accept: 'image/*' }, ([file]) => {
        if (!file) return;
        if (hold) {
          onPicture(holdPicture(file));
          return;
        }
        runInBackground(storeBackgroundPicture(app, file).then(onPicture, (error: unknown) => {
          showNotice(t('ringPanel.pictureFailed', { name: file.name }));
          throw error;
        }), 'Storing a background picture');
      }),
    },
  ];
}
