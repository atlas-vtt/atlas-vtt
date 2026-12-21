import { App, TFile } from 'obsidian';
import type { AtlasView } from '../atlas-view';
import { dropAurasOf } from '../measure/auraUpkeep';
import { isPersistedMapEnvelope } from './MapPersistence';
import { openMapViews, SCENE_FILE_CONCURRENCY, updateScenes } from './collectionScenes';
import { runUntracked } from '../stores/history';
import { normalizeImagePath } from '../utils/pathUtils';
import { inPool } from '../utils/inPool';

/**
 * Map tokens reference a token asset by its image path. Deleting the asset
 * trashes that image, so these helpers find and remove the placements first.
 */

function placesImage(imagePaths: Set<string>, tokenImagePath: string | undefined): boolean {
  return !!tokenImagePath && imagePaths.has(normalizeImagePath(tokenImagePath));
}

/** The tokens a view shows now that place one of `images`, saved to its file or not yet. */
const livePlacements = (view: AtlasView, images: Set<string>): string[] => Object.values(view.getStore().getState().objects.tokens)
  .filter((token) => placesImage(images, token.imagePath))
  .map((token) => token.id);

/** The scene files a loaded view shows with a placement of `images`, saved yet or not; the store names the scene, not the tab. */
function liveScenes(app: App, images: Set<string>): TFile[] {
  return openMapViews(app).flatMap((view) => {
    const { mapLoaded, mapPath } = view.getStore().getState();
    const file = mapLoaded && mapPath && livePlacements(view, images).length > 0 ? app.vault.getFileByPath(mapPath) : null;
    return file ? [file] : [];
  });
}

/** Map files that place at least one token using any of the given images, on disk or in an open view that has not saved it yet. */
export async function findTokenPlacements(app: App, imagePaths: readonly string[]): Promise<TFile[]> {
  if (imagePaths.length === 0) return [];
  const images = new Set(imagePaths.map(normalizeImagePath));
  const mapFiles = app.vault.getFiles().filter((f) => f.extension === 'atlasmap');
  const matches = await inPool(mapFiles, SCENE_FILE_CONCURRENCY, async (file) => {
    try {
      const raw: unknown = JSON.parse(await app.vault.cachedRead(file));
      const tokens = isPersistedMapEnvelope(raw) ? raw.state?.objects?.tokens : undefined;
      return tokens && Object.values(tokens).some((token) => placesImage(images, token.imagePath)) ? file : null;
    } catch (error) {
      console.error(`[tokenAssetPlacements] Error reading map ${file.path}:`, error);
      return null;
    }
  });
  return [...new Map([...matches.flatMap((file) => file ?? []), ...liveScenes(app, images)].map((file) => [file.path, file])).values()];
}

/** `content` without the placements of `images`, null when it has none. */
function stripTokensFromMapJson(content: string, images: Set<string>): string | null {
  const raw: unknown = JSON.parse(content);
  const objects = isPersistedMapEnvelope(raw) ? raw.state?.objects : undefined;
  const tokens = objects?.tokens;
  if (!objects || !tokens) return null;
  const removed = Object.entries(tokens).filter(([, token]) => placesImage(images, token.imagePath)).map(([id]) => id);
  if (removed.length === 0) return null;
  for (const id of removed) delete tokens[id];
  // A token's auras go with it, as in an open map.
  dropAurasOf({ measures: objects.measures, tokens }, removed);
  return JSON.stringify(raw, null, 2);
}

/**
 * Removes every placement of the given images from the scenes that stay, `mapFiles` and those a
 * loaded view shows with one not saved yet, the way Atlas changes any scene that may be open
 * (`updateScenes`). A scene `goes` picks goes to the trash with them and keeps them. Their art goes
 * to the trash, so they leave for good: the removal is no step of the GM, and every history a GM's
 * view keeps, its scene's and its other tabs', forgets them, those of placements the GM has undone
 * included.
 */
export async function removeTokenPlacements(
  app: App, mapFiles: readonly TFile[], imagePaths: readonly string[], goes: (path: string) => boolean = () => false,
): Promise<void> {
  const images = new Set(imagePaths.map(normalizeImagePath));
  const scenes = new Map([...mapFiles, ...liveScenes(app, images)].map((file) => [file.path, file]));
  await updateScenes(app, [...scenes.values()].filter((file) => !goes(file.path)), {
    updateOpen: (view) => {
      const ids = livePlacements(view, images);
      const store = view.getStore();
      if (ids.length > 0) runUntracked(store, () => store.getState().removeObjects(ids));
    },
    rewrite: (content) => stripTokensFromMapJson(content, images),
  });
  for (const view of openMapViews(app)) {
    try {
      view.forgetTokens((token) => placesImage(images, token.imagePath));
    } catch (error) {
      console.error(`[tokenAssetPlacements] Error forgetting placements in the history of ${view.file?.path ?? 'a view'}:`, error);
    }
  }
}
