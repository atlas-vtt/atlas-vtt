import { useEffect } from 'react';
import { TFile, type App } from 'obsidian';
import type { AnyAsset, MapAsset, Tab } from '../types';
import { spawnAndClose, spawnTokenAsset, spawnEncounterTokens, type SpawnContext } from '../utils/tokenSpawnService';
import type { AssetService } from '../../../../services/AssetService';
import type { AtlasView } from '../../../../atlas-view';
import { useStableCallback } from '../../../../react/hooks/useStableCallback';
import { scenePrefillFromMap } from '../utils/sceneCreation';
import { diceRandom } from '../../../../services/offlineDiceInputs';
import { runInBackground } from '../../../../utils/backgroundTask';
import { MapScenes, latestSceneOn } from '../utils/mapScenes';
import { openBook } from '../utils/bookActions';
import { getLoadedAtlasView, loadAtlasView } from '../../../../plugin/atlasLeaves';
import { sceneBackground } from '../../../../services/sceneBackground';
import { normalizeImagePath } from '../../../../utils/pathUtils';
import { buildMapPyramid } from '../../../../pixi/mosaicCanvas/prebuildMosaicCanvas';

export interface OpenAssetDeps {
  app: App;
  view: AtlasView | null;
  assetService: AssetService | null;
  onClose: () => void;
  /** The collection shown, whose scenes a map's main action opens. */
  collectionId: string;
}

/** `shown`: the card was pressed (double-click, its button), so of a selection of scenes it is the one shown. */
export type OpenAsset = (asset: AnyAsset, spawnCount: number, selectedIds?: readonly string[], shown?: boolean) => Promise<void>;

type SceneDeps = Omit<OpenAssetDeps, 'collectionId'>;

/** The map file of a scene asset; null when the scene or its file is gone. */
async function sceneFile(deps: SceneDeps, assetId: string): Promise<TFile | null> {
  const serviceAsset = await deps.assetService?.getAssetById(assetId);
  if (serviceAsset?.type !== 'scene' || !serviceAsset.data?.mapPath) return null;
  const file = deps.app.vault.getAbstractFileByPath(serviceAsset.data.mapPath);
  return file instanceof TFile ? file : null;
}

/**
 * Opens a scene in the current tab; the asset manager fades out while the scene loads behind it. False when the
 * scene or its map file is gone.
 */
export async function openScene(deps: SceneDeps, assetId: string): Promise<boolean> {
  const file = await sceneFile(deps, assetId);
  if (!file) return false;
  deps.onClose();
  await deps.app.workspace.getLeaf(false).openFile(file);
  return true;
}

/**
 * Opens several scenes as tabs behind the scene shown, which stays active, or, given `shownId`, opens that one
 * in front of them; without an open map that one or the first of them opens as `openScene` does. Their map
 * images are then built one after another, so each opens quickly later.
 */
export async function openScenes(deps: SceneDeps, assetIds: readonly string[], shownId?: string): Promise<void> {
  const scenes = await Promise.all(assetIds.map(async (id) => ({ id, file: await sceneFile(deps, id) })));
  const files = scenes.flatMap(({ file }) => (file ? [file] : []));
  const shown = scenes.find(({ id }) => id === shownId)?.file ?? null;
  const [first] = files;
  if (!first) return;
  deps.onClose();
  const open = (file: TFile): Promise<void> => deps.app.workspace.getLeaf(false).openFile(file);
  let view = await loadAtlasView(deps.app);
  if (!view) {
    await open(shown ?? first);
    view = getLoadedAtlasView(deps.app);
  } else if (shown) {
    await open(shown);
  }
  for (const file of view?.openInBackground(files) ?? []) {
    const background = await sceneBackground(deps.app, file.path);
    if (background) await buildMapPyramid(deps.app, normalizeImagePath(background)).catch((error: unknown) => console.debug(`[Atlas] The map of ${file.path} was not built ahead`, error));
  }
}

/**
 * A map's main action: opens the scene of the collection last saved on the map, and starts a new scene on it only
 * where it has none, so playing a map twice never makes a second scene of it.
 */
export async function openMap(deps: OpenAssetDeps, map: MapAsset): Promise<void> {
  const scenes = deps.assetService ? await MapScenes.forApp(deps.app).read(deps.assetService, deps.collectionId) : [];
  const latest = latestSceneOn(map.mapFilePath, scenes);
  if (latest && await openScene(deps, latest.id)) return;
  window.dispatchEvent(new CustomEvent('create-scene-from-map', { detail: scenePrefillFromMap(map) }));
}

/**
 * The primary action of an asset (double-click or its spawn button): tokens
 * and encounters go into the GM's hand to be placed on the map, or into the
 * initiative tracker beside it where the tracker's Add combatant opened the
 * asset manager; scenes open,
 * maps open their latest scene or start one (`openMap`), books open in their provider. On the Maps tab the
 * collection's scenes are read ahead, so a map's menu can offer its scene.
 * The returned function keeps one identity across renders.
 */
export function useOpenAsset(deps: OpenAssetDeps, tab: Tab): OpenAsset {
  const { app, assetService, collectionId } = deps;
  useEffect(() => {
    if (tab === 'maps' && assetService) runInBackground(MapScenes.forApp(app).read(assetService, collectionId), 'Reading the scenes of the maps');
  }, [app, assetService, collectionId, tab]);

  return useStableCallback(async (asset: AnyAsset, spawnCount: number, selectedIds?: readonly string[], shown = false): Promise<void> => {
    const spawnCtx: SpawnContext = {
      app: deps.app, view: deps.view, assetService: deps.assetService, random: diceRandom,
    };
    const placement = deps.view?.getStore().getState().assetManagerAddsCombatants ? 'beside' : 'map';
    switch (asset.type) {
      case 'maps':
        await openMap(deps, asset);
        return;
      case 'tokens':
        await spawnAndClose(spawnCtx, deps.onClose, (ctx) => spawnTokenAsset(ctx, asset, Math.max(1, spawnCount), placement));
        return;
      case 'scenes':
        // A selected card opens the whole selection: behind the scene shown, or, pressed, with that card's scene in front
        await (selectedIds && selectedIds.length > 1 && selectedIds.includes(asset.id) ? openScenes(deps, selectedIds, shown ? asset.id : undefined) : openScene(deps, asset.id));
        return;
      case 'encounters':
        await spawnAndClose(spawnCtx, deps.onClose, (ctx) => spawnEncounterTokens(ctx, asset, placement));
        return;
      case 'books':
        openBook(deps.onClose, asset.id);
    }
  });
}
