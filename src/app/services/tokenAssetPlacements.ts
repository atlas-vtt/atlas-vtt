import { App, TFile } from 'obsidian';
import { ATLAS_VIEW_TYPE, isAtlasView } from '../atlasViewType';
import { dropAurasOf } from '../measure/auraUpkeep';
import { isPersistedMapEnvelope } from './MapPersistence';
import { withoutObjects } from '../stores/forgottenObjects';
import { getHistoryStore, runUntracked } from '../stores/history';
import { normalizeImagePath } from '../utils/pathUtils';
import { inPool } from '../utils/inPool';

const MAP_READ_CONCURRENCY = 8;

/**
 * Map tokens reference a token asset by its image path. Deleting the asset
 * trashes that image, so these helpers find and remove the placements first.
 */

function placesImage(imagePaths: Set<string>, tokenImagePath: string | undefined): boolean {
  return !!tokenImagePath && imagePaths.has(normalizeImagePath(tokenImagePath));
}

/** Map files that place at least one token using any of the given images. */
export async function findTokenPlacements(app: App, imagePaths: readonly string[]): Promise<TFile[]> {
  if (imagePaths.length === 0) return [];
  const images = new Set(imagePaths.map(normalizeImagePath));
  const mapFiles = app.vault.getFiles().filter((f) => f.extension === 'atlasmap');
  const matches = await inPool(mapFiles, MAP_READ_CONCURRENCY, async (file) => {
    try {
      const raw: unknown = JSON.parse(await app.vault.cachedRead(file));
      const tokens = isPersistedMapEnvelope(raw) ? raw.state?.objects?.tokens : undefined;
      return tokens && Object.values(tokens).some((token) => placesImage(images, token.imagePath)) ? file : null;
    } catch (error) {
      console.error(`[tokenAssetPlacements] Error reading map ${file.path}:`, error);
      return null;
    }
  });
  return matches.filter((file): file is TFile => file !== null);
}

/** Strips the placements of `images` from a map file's text; `removed` gets their ids. */
function stripTokensFromMapJson(content: string, images: Set<string>, removed: string[]): string {
  const raw: unknown = JSON.parse(content);
  const objects = isPersistedMapEnvelope(raw) ? raw.state?.objects : undefined;
  const tokens = objects?.tokens;
  if (!objects || !tokens) return content;
  removed.push(...Object.entries(tokens).filter(([, token]) => placesImage(images, token.imagePath)).map(([id]) => id));
  for (const id of removed) delete tokens[id];
  // A token's auras go with it, as in an open map.
  dropAurasOf({ measures: objects.measures, tokens }, removed);
  return JSON.stringify(raw, null, 2);
}

/**
 * Removes every placement of the given images from open map views and from map files on disk.
 * Their art goes to the trash, so they leave for good: the removal is no step of the GM, and the
 * histories kept for the scene, its open view's and its background tabs', forget them.
 */
export async function removeTokenPlacements(app: App, mapFiles: readonly TFile[], imagePaths: readonly string[]): Promise<void> {
  const images = new Set(imagePaths.map(normalizeImagePath));
  const openViews = app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE)
    .map((leaf) => leaf.view)
    .filter(isAtlasView);

  for (const mapFile of mapFiles) {
    const view = openViews.find((v) => v.file?.path === mapFile.path);
    try {
      const removed: string[] = [];
      if (view) {
        const store = view.getStore();
        removed.push(...Object.values(store.getState().objects.tokens)
          .filter((token) => placesImage(images, token.imagePath))
          .map((token) => token.id));
        runUntracked(store, () => store.getState().removeObjects(removed));
        const history = getHistoryStore(store);
        history?.setState(withoutObjects(history.getState(), removed));
        await view.saveMap();
      } else {
        await app.vault.process(mapFile, (content) => stripTokensFromMapJson(content, images, removed));
      }
      for (const other of openViews) other.forgetObjectsInTab(mapFile.path, removed);
    } catch (error) {
      console.error(`[tokenAssetPlacements] Error updating map ${mapFile.path}:`, error);
    }
  }
}
