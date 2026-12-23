import type { App } from 'obsidian';
import type { AtlasView } from '../atlas-view';
import { MapController } from '../MapController';
import { hasLevels, resolveLevel, viewedLevelId } from '../levels/sceneLevels';
import { presentedSceneOf } from './presentedScene';
import type { TrackedSources } from './presentedSceneTracker';

/**
 * Whether `view` shows players' level of the presented scene, its map image loaded, while its tab
 * is the presented one; true for any other tab, which players never see live.
 */
export function showsPresentedLevel(view: AtlasView): boolean {
  const state = view.atlasStore.getState();
  if (!hasLevels(state.levels)) return true;
  const presented = presentedSceneOf(view.app).get();
  if (!presented || view.tabMetaStore.getState().activeTabId !== presented.tabId) return true;
  return viewedLevelId(state) === resolveLevel(state.levels, presented.levelId)
    && MapController.showsViewedLevel(view.serviceManager.getRendererService().getRenderer()?.getMapImage() ?? null, state);
}

/**
 * After level `deleted` of the scene `view` shows went, players who were shown it are shown
 * `target`, the level that took its objects, as the GM's view is.
 */
export function presentLevelInsteadOf(view: AtlasView, deleted: string, target: string): void {
  const presented = presentedSceneOf(view.app);
  const scene = presented.get();
  if (scene?.levelId !== deleted || scene.tabId !== view.tabMetaStore.getState().activeTabId) return;
  presented.set({ ...scene, levelId: target });
}

/**
 * Whether `view` shows players' level of the presented scene, which a level switch changes, and its map image loading
 * that level's background or players being shown another level, as when the level they saw is deleted.
 */
export const presentedLevelSource = (app: App, view: AtlasView): NonNullable<TrackedSources['level']> => ({
  shows: () => showsPresentedLevel(view),
  viewed: () => viewedLevelId(view.atlasStore.getState()),
  follow: (listener) => {
    // Presenting nothing shows players no level: a held window stays held
    const stops = [presentedSceneOf(app).onChange((scene) => {
      if (scene) listener();
    }), MapController.onBackgroundLoaded((mapImage) => {
      if (mapImage === view.serviceManager.getRendererService().getRenderer()?.getMapImage()) listener();
    })];
    return () => stops.forEach((stop) => stop());
  },
});
