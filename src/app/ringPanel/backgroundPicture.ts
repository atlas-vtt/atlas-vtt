import type { App } from 'obsidian';
import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import { IMAGE_PRESETS, optimizeImage } from '../imageProcessing/imageProcessing';
import { storedArtExtension } from '../services/assetImageFiles';
import { writeAssetFile } from '../services/storedArt';
import { t } from '../i18n';
import { showNotice } from '../ui/notice';
import { pickVaultPicture } from '../ui/vaultPicturePicker';
import { runInBackground } from '../utils/backgroundTask';
import { pickFiles } from './pickFiles';

/** A background is never shown larger than a token's whole art. */
const BACKGROUND_PRESET = { maxWidth: 1024, maxHeight: 1024, quality: IMAGE_PRESETS.token.quality };

/** Stores a picture from the computer as a background in Atlas's assets folder, converted like token art; returns its path. */
export async function storeBackgroundPicture(app: App, file: File): Promise<string> {
  const { image } = await optimizeImage(file, BACKGROUND_PRESET);
  const bytes = await image.arrayBuffer();
  return writeAssetFile(app, file.name.replace(/\.[^.]+$/, ''), bytes, storedArtExtension(bytes));
}

/** Where a background picture comes from: the vault, or the computer. */
export function backgroundPictureEntries(app: App, onPicture: (path: string) => void): ContextMenuEntry[] {
  return [
    {
      type: 'item', label: t('ringPanel.fromVault'), icon: 'folder-open',
      onClick: () => pickVaultPicture(app, { placeholder: t('ringPanel.pickBackground'), none: t('fog.noPictures') }, onPicture),
    },
    {
      type: 'item', label: t('ringPanel.fromComputer'), icon: 'upload',
      onClick: () => pickFiles(activeDocument, { accept: 'image/*' }, ([file]) => {
        if (!file) return;
        runInBackground(storeBackgroundPicture(app, file).then(onPicture, (error: unknown) => {
          showNotice(t('ringPanel.pictureFailed', { name: file.name }));
          throw error;
        }), 'Storing a background picture');
      }),
    },
  ];
}
