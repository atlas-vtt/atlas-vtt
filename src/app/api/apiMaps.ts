import type { App } from 'obsidian';
import { optimizeUpload } from '../packages/components/asset-manager/token-creator/tokenImages';
import { prebuildMosaicCanvasAt } from '../pixi/mosaicCanvas/prebuildMosaicCanvas';
import { AssetService } from '../services/AssetService';
import { AssetThumbnailService } from '../services/AssetThumbnailService';
import { createScene, freeSceneName, SceneNameTakenError } from '../services/createScene';
import { safeFileName } from '../services/musicBundle/musicBundleFormat';
import { ArtBatch, type StoredArt } from '../services/storedArt';
import { isRecord } from '../utils/guards';
import { apiError } from './apiError';
import { assetsChanged, NO_COLLECTION, nonEmpty, readArt, readTags, registeredTags, requireCollection } from './apiLibraryShared';
import { stillRunning, stopIfUnloaded, type Running } from './apiRunning';
import type { CreatedMap } from './apiTypes';

const CREATE = 'libraryMaps.create';
const MAX_SCENE_ATTEMPTS = 5;

interface MapInput {
  collectionId: string;
  name: string;
  art: File;
  tags?: readonly string[];
  createScene: boolean;
}

function readMapInput(value: unknown): MapInput {
  if (!isRecord(value)) throw apiError(CREATE, 'the map is no object.');
  const collectionId = nonEmpty(Reflect.get(value, 'collectionId'));
  const name = nonEmpty(Reflect.get(value, 'name'));
  const makeScene: unknown = Reflect.get(value, 'createScene');
  if (!collectionId) throw apiError(CREATE, NO_COLLECTION);
  if (!name) throw apiError(CREATE, 'the map has no name.');
  if (makeScene !== undefined && typeof makeScene !== 'boolean') throw apiError(CREATE, 'createScene is no boolean.');
  const art = readArt(CREATE, Reflect.get(value, 'image'), name);
  const tags = readTags(CREATE, Reflect.get(value, 'tags'));
  return { collectionId, name, art, ...(tags && { tags }), createScene: makeScene === true };
}

/** Safe single-segment scene filename derived from a map's display name: strips path traversal and OS-illegal characters. */
const safeSceneName = (name: string): string => safeFileName(name.replace(/\.{2,}/g, ' '), 'Scene');

/** Creates a scene on `mapFilePath`, picking a unique safe name when one already exists in the collection. */
async function createSceneForMap(
  app: App,
  assets: AssetService,
  running: Running,
  collectionId: string,
  name: string,
  mapFilePath: string,
  tags: readonly string[],
): Promise<{ sceneId: string; scenePath: string }> {
  const safeName = safeSceneName(name);
  for (let attempt = 0; attempt < MAX_SCENE_ATTEMPTS; attempt++) {
    const sceneName = freeSceneName(app, collectionId, safeName);
    try {
      const created = await stillRunning(running, createScene(app, assets, { name: sceneName, collectionId, background: mapFilePath, tags }));
      return { sceneId: created.asset.id, scenePath: created.file.path };
    } catch (error) {
      if (!(error instanceof SceneNameTakenError) || attempt === MAX_SCENE_ATTEMPTS - 1) throw error;
    }
  }
  throw apiError(CREATE, 'could not pick a free scene name.');
}

/**
 * `libraryMaps.create`: makes a library map as Atlas's map creator does — image optimised, written with a thumbnail,
 * mosaic prebuilt, and optionally creates a scene on it (`createScene`).
 */
export async function createMap(app: App, running: Running, value: unknown): Promise<CreatedMap> {
  const input = readMapInput(value);
  const assets = AssetService.getInstance(app);
  await stillRunning(running, requireCollection(CREATE, assets, input.collectionId));
  const converted = await stillRunning(running, optimizeUpload(input.art, 'map', { thumbnail: true }));
  // Written under the index lock so a collection deleted while converting is never recreated.
  const { map, tags } = await stillRunning(running, assets.runExclusive(async () => {
    await stillRunning(running, requireCollection(CREATE, assets, input.collectionId));
    const mapTags = input.tags ? await stillRunning(running, registeredTags(assets, input.collectionId, 'maps', input.tags)) : [];
    const batch = new ArtBatch<never>(app, AssetThumbnailService.getInstance(app, assets));
    let stored: StoredArt;
    try {
      stored = await batch.write({ name: input.name, bytes: await converted.image.arrayBuffer(), thumbnail: converted.thumbnail });
    } catch (error) {
      await batch.discard();
      throw error;
    }
    const added = await batch.register(async () => {
      stopIfUnloaded(running);
      return assets.addAssets([{
        type: 'map', name: input.name, mapFilePath: stored.imagePath, collection: input.collectionId, tags: mapTags,
        ...(stored.thumbnailPath && { thumbnailPath: stored.thumbnailPath }),
      }]);
    });
    const created = added[0];
    if (created?.type !== 'map') throw apiError(CREATE, 'map was not registered.');
    return { map: created, tags: mapTags };
  }));
  let scene: { sceneId: string; scenePath: string } | null = null;
  try {
    if (input.createScene) scene = await createSceneForMap(app, assets, running, input.collectionId, input.name, map.mapFilePath, tags);
  } catch (error) {
    try { await assets.deleteAssets([map.id]); } catch { /* Best-effort rollback; report the scene failure. */ }
    throw error;
  } finally {
    if (running()) assetsChanged(app);
  }
  prebuildMosaicCanvasAt(app, map.mapFilePath);
  return Object.freeze({ id: map.id, mapFilePath: map.mapFilePath, ...(scene && { sceneId: scene.sceneId, scenePath: scene.scenePath }) });
}
