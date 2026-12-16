import { App, TFile } from 'obsidian';
import { ATLAS_VIEW_TYPE, isAtlasView } from '../atlasViewType';
import type { AtlasView } from '../atlas-view';
import { dropAurasOf } from '../measure/auraUpkeep';
import { isPersistedMapEnvelope } from './MapPersistence';
import { runUntracked } from '../stores/history';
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

const openViews = (app: App): AtlasView[] => app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE).map((leaf) => leaf.view).filter(isAtlasView);

/** The tokens an open view shows now that place one of `images`, saved to its file or not yet. */
const livePlacements = (view: AtlasView, images: Set<string>): string[] => Object.values(view.getStore().getState().objects.tokens)
  .filter((token) => placesImage(images, token.imagePath))
  .map((token) => token.id);

/** Map files that place at least one token using any of the given images, on disk or in an open view that has not saved it yet. */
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
  const placing = new Map(matches.flatMap((file) => (file ? [[file.path, file] as const] : [])));
  for (const view of openViews(app)) {
    const file = view.file && livePlacements(view, images).length > 0 ? app.vault.getFileByPath(view.file.path) : null;
    if (file) placing.set(file.path, file);
  }
  return [...placing.values()];
}

function stripTokensFromMapJson(content: string, images: Set<string>): string {
  const raw: unknown = JSON.parse(content);
  const objects = isPersistedMapEnvelope(raw) ? raw.state?.objects : undefined;
  const tokens = objects?.tokens;
  if (!objects || !tokens) return content;
  const removed = Object.entries(tokens).filter(([, token]) => placesImage(images, token.imagePath)).map(([id]) => id);
  for (const id of removed) delete tokens[id];
  // A token's auras go with it, as in an open map.
  dropAurasOf({ measures: objects.measures, tokens }, removed);
  return JSON.stringify(raw, null, 2);
}

/**
 * Removes every placement of the given images from the scenes that stay: from every open view, as
 * it shows them now, saved or not, and from `mapFiles` no view has open. A scene `goes` picks goes
 * to the trash with them and keeps them. Their art goes to the trash, so they leave for good: the
 * removal is no step of the GM, and every history an open view keeps, its scene's and its other
 * tabs', forgets them, those of placements the GM has undone included.
 */
export async function removeTokenPlacements(
  app: App, mapFiles: readonly TFile[], imagePaths: readonly string[], goes: (path: string) => boolean = () => false,
): Promise<void> {
  const images = new Set(imagePaths.map(normalizeImagePath));
  const views = openViews(app);
  const open = new Set(views.flatMap((view) => (view.file ? [view.file.path] : [])));
  for (const view of views) {
    if (!view.file || goes(view.file.path)) continue;
    try {
      const ids = livePlacements(view, images);
      if (ids.length === 0) continue;
      const store = view.getStore();
      runUntracked(store, () => store.getState().removeObjects(ids));
      await view.saveMap();
    } catch (error) {
      console.error(`[tokenAssetPlacements] Error updating map ${view.file.path}:`, error);
    }
  }
  // In a pool, as the search reads them: a delete holds the index lock while it rewrites them.
  await inPool(mapFiles.filter((file) => !open.has(file.path) && !goes(file.path)), MAP_READ_CONCURRENCY, async (mapFile) => {
    try {
      await app.vault.process(mapFile, (content) => stripTokensFromMapJson(content, images));
    } catch (error) {
      console.error(`[tokenAssetPlacements] Error updating map ${mapFile.path}:`, error);
    }
  });
  for (const view of views) {
    try {
      view.forgetTokens((token) => placesImage(images, token.imagePath));
    } catch (error) {
      console.error(`[tokenAssetPlacements] Error forgetting placements in the history of ${view.file?.path ?? 'a view'}:`, error);
    }
  }
}
