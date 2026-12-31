import type { App, Menu, TAbstractFile } from 'obsidian';
import { TFile } from 'obsidian';
import { t } from '../i18n';
import { previewFromFile } from '../packages/components/asset-manager/token-creator/previewItems';
import { SAVE_CONCURRENCY } from '../packages/components/asset-manager/token-creator/saveLimits';
import { saveTokenPreviews } from '../packages/components/asset-manager/token-creator/saveTokenPreviews';
import { vaultImageFile } from '../packages/components/asset-manager/token-creator/vaultImageFile';
import { AssetService } from '../services/AssetService';
import type { GlobalAssetManagerService } from '../services/GlobalAssetManagerService';
import { showNotice } from '../ui/notice';
import { runInBackground } from '../utils/backgroundTask';
import { isVaultImage } from '../utils/vaultImage';

/** The part of the asset manager that shows the maps made. */
type ShowsMaps = Pick<GlobalAssetManagerService, 'open'>;

/**
 * Makes a library map of each vault image, as Add maps does with its defaults: a converted copy in the default
 * collection, the image itself left as it is. The asset manager then opens on the maps made, also where others failed.
 */
export async function createMapsFromImages(app: App, assetManager: ShowsMaps, images: readonly TFile[]): Promise<void> {
  const assetService = AssetService.getInstance(app);
  const working = showNotice(t('creator.saving.addMaps'), 0);
  const made: string[] = [];
  try {
    await assetService.getCollections();
    const collection = assetService.getDefaultCollectionId();
    // A few at a time: their files are held in memory until they are stored.
    for (let offset = 0; offset < images.length; offset += SAVE_CONCURRENCY) {
      const files = await Promise.all(images.slice(offset, offset + SAVE_CONCURRENCY).map((image) => vaultImageFile(app, image)));
      await saveTokenPreviews({
        app, assetService, mode: 'map', previews: files.map(previewFromFile), collection, tags: [],
        waitForOptimized: async () => undefined,
        onMapsSaved: (ids) => { made.push(...ids); },
      });
    }
  } finally {
    working.hide();
    if (made.length > 0) assetManager.open('maps', { ids: made });
  }
}

/** Adds the entry that makes maps of the images among `files`; none without an image. */
export function addCreateMapItem(menu: Menu, app: App, assetManager: ShowsMaps, files: readonly TAbstractFile[]): void {
  const images = files.filter((file): file is TFile => file instanceof TFile && isVaultImage(file));
  if (images.length === 0) return;
  menu.addItem((item) => {
    item.setTitle(images.length === 1 ? t('image.createMap') : t('image.createMaps', { count: images.length })).setIcon('map')
      .onClick(() => runInBackground(createMapsFromImages(app, assetManager, images), 'Creating maps from images', t('image.createMapFailed')));
  });
}
