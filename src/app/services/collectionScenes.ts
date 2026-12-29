import type { App, TFile } from 'obsidian';
import { processKept } from '../plugin/cutWrites';
import type { AtlasView } from '../atlas-view';
import { ATLAS_VIEW_TYPE, isAtlasView } from '../atlasViewType';
import { storeLegacyResources } from '../resources/legacyResourcesMigration';
import { inPool } from '../utils/inPool';
import { AssetService } from './AssetService';

/** How many scene files are read or rewritten at a time. */
export const SCENE_FILE_CONCURRENCY = 8;

/** The game master's open map views; the player view only mirrors them. */
export function openMapViews(app: App): AtlasView[] {
  return app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE)
    .map((leaf) => leaf.view)
    .filter((view): view is AtlasView => isAtlasView(view) && !view.getStore().getState().isPlayerView);
}

/** Every view whose store is bound to the scene at `path`, as `viewOnScene` tells them. */
const viewsOnScene = (app: App, path: string): AtlasView[] => openMapViews(app).filter((view) => view.getStore().getState().mapPath === path);

/**
 * The view whose store is bound to the scene at `path`, loaded or still loading. The store
 * decides, not the view's tab: a tab may name a scene that failed to open, while the store
 * is empty or still holds the scene before it.
 */
export function viewOnScene(app: App, path: string): AtlasView | undefined {
  return viewsOnScene(app, path)[0];
}

/** The map files of the collection's scenes. */
export function collectionMapFiles(app: App, collectionId: string, assets: AssetService = AssetService.getInstance(app)): TFile[] {
  return app.vault.getFiles()
    .filter((file) => file.extension === 'atlasmap' && assets.getCollectionForMap(file.path) === collectionId);
}

/**
 * Stores the resources of the collections saved before resources existed (`storeLegacyResources`),
 * reading their scenes for the secondary bar. Fails when a collection could not be read.
 */
export function storeLegacyCollectionResources(app: App, assets: AssetService = AssetService.getInstance(app)): Promise<void> {
  return storeLegacyResources(assets, (collectionId) =>
    Promise.all(collectionMapFiles(app, collectionId, assets).map((file) => app.vault.cachedRead(file))));
}

interface SceneUpdate {
  /** Changes an open map in its store; the view then saves it. */
  updateOpen: (view: AtlasView) => void;
  /** New content for a closed map file, or null when it does not change. */
  rewrite: (content: string) => string | null;
}

/**
 * Applies `update` to every scene of the collection (`updateScenes`). Returns the map files, so
 * callers can also update what lives beside them (e.g. scene snapshots).
 */
export async function updateCollectionScenes(app: App, collectionId: string, update: SceneUpdate): Promise<TFile[]> {
  const files = collectionMapFiles(app, collectionId);
  await updateScenes(app, files, update);
  return files;
}

/**
 * Applies `update` to each scene of `files`, a few at a time: in the store of every view that has
 * it loaded, which then saves it, else in the map file. A scene that fails is logged and the rest go on.
 */
export async function updateScenes(app: App, files: readonly TFile[], update: SceneUpdate): Promise<void> {
  await inPool(files, SCENE_FILE_CONCURRENCY, async (file) => {
    try {
      const rewriteFile = async (): Promise<void> => {
        if (update.rewrite(await app.vault.read(file)) !== null) {
          await processKept(app, file, (latest) => update.rewrite(latest) ?? latest);
        }
      };
      const views = viewsOnScene(app, file.path);
      if (views.length === 0) await rewriteFile();
      for (const view of views) {
        const { mapLoaded, persistenceEnabled } = view.getStore().getState();
        if (mapLoaded) {
          update.updateOpen(view);
          await view.saveMap();
          // A store that does not save now (a load leaves the scene, a pin is dragged) saved none of
          // the update. Its saves under way are older than the update, and saveMap waits for them, but
          // for one it gives up on as stalled; each later one carries the update. So the file takes it now,
          // as a closed one.
          if (!persistenceEnabled) await rewriteFile();
        } else {
          // The scene is still loading: its load must not finish on the content from before
          await view.reloadActiveScene(rewriteFile);
        }
      }
    } catch (error) {
      console.error(`[Atlas] Could not update scene ${file.path}:`, error);
    }
  });
}
