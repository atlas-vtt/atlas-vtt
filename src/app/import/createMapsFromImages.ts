import type { App, Menu, TAbstractFile } from 'obsidian';
import { TFile } from 'obsidian';
import { t } from '../i18n';
import { previewFromFile } from '../packages/components/asset-manager/token-creator/previewItems';
import { SAVE_BYTES, SAVE_CONCURRENCY } from '../packages/components/asset-manager/token-creator/saveLimits';
import { saveTokenPreviews } from '../packages/components/asset-manager/token-creator/saveTokenPreviews';
import { vaultImageFile } from '../packages/components/asset-manager/token-creator/vaultImageFile';
import { AssetService } from '../services/AssetService';
import type { GlobalAssetManagerService } from '../services/GlobalAssetManagerService';
import { showNotice } from '../ui/notice';
import { runInBackground } from '../utils/backgroundTask';
import { isVaultImage } from '../utils/vaultImage';

/** `images` in turns, in order: as many as are saved side by side, within the bytes held at one time; a larger one alone. */
function turnsOf(images: readonly TFile[]): TFile[][] {
  const turns: TFile[][] = [];
  let bytes = 0;
  for (const image of images) {
    const turn = turns[turns.length - 1];
    if (turn && turn.length < SAVE_CONCURRENCY && bytes + image.stat.size <= SAVE_BYTES) {
      turn.push(image);
      bytes += image.stat.size;
    } else {
      turns.push([image]);
      bytes = image.stat.size;
    }
  }
  return turns;
}

/** The image's file, or null, once the GM was told, where it cannot be read. */
async function readImage(app: App, image: TFile): Promise<File | null> {
  try {
    return await vaultImageFile(app, image);
  } catch (error) {
    console.error(`[Atlas] Could not read ${image.path}:`, error);
    showNotice(t('image.createMapUnread', { name: image.name }));
    return null;
  }
}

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
    for (const turn of turnsOf(images)) {
      const files = (await Promise.all(turn.map((image) => readImage(app, image)))).filter((file) => file !== null);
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
