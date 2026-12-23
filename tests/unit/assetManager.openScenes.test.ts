import { describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AtlasView } from '../../src/app/atlas-view';
import { createTabMetaStore } from '../../src/app/stores/tabMetaStore';
import { openScenes, type OpenAssetDeps } from '../../src/app/packages/components/asset-manager/hooks/useOpenAsset';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../src/app/storeFactory', () => ({ createViewAtlasStore: vi.fn() }));

const scenePath = (name: string): string => `atlas-vtt/collections/Default/scenes/${name}.atlasmap`;

function setup(openScenesNow: string[]) {
  const tabMetaStore = createTabMetaStore();
  for (const name of openScenesNow) tabMetaStore.getState().addTab(scenePath(name), name);
  const openFile = vi.fn(async (): Promise<void> => {});
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => new TFile(path),
      cachedRead: async () => JSON.stringify({ state: {} }),
    },
    workspace: { getLeaf: () => ({ openFile }), requestSaveLayout: vi.fn() },
  };
  const view = Object.setPrototypeOf({ tabMetaStore, app }, AtlasView.prototype) as AtlasView;
  const leaf = { view, loadIfDeferred: async (): Promise<void> => {} };
  Object.assign(app.workspace, { getLeavesOfType: () => [leaf] });
  const deps = {
    app, view,
    onClose: vi.fn(),
    assetService: { getAssetById: async (id: string) => ({ type: 'scene', data: { mapPath: scenePath(id) } }) },
  } as unknown as OpenAssetDeps;
  return { deps, tabMetaStore, openFile };
}

describe('opening several selected scenes from the asset manager', () => {
  it('adds each as a tab behind the scene shown, which stays active', async () => {
    const { deps, tabMetaStore, openFile } = setup(['Keep']);
    const shown = tabMetaStore.getState().activeTabId;

    await openScenes(deps, ['Crypt', 'Keep', 'Tower']);

    const { tabs, activeTabId } = tabMetaStore.getState();
    expect(tabs.map((tab) => tab.displayName)).toEqual(['Keep', 'Crypt', 'Tower']);
    expect(activeTabId).toBe(shown);
    expect(openFile).not.toHaveBeenCalled();
    expect(deps.onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the scene of the card pressed, with the others behind', async () => {
    const { deps, tabMetaStore, openFile } = setup(['Keep']);

    await openScenes(deps, ['Crypt', 'Keep', 'Tower'], 'Tower');

    expect(openFile).toHaveBeenCalledTimes(1);
    expect(openFile).toHaveBeenCalledWith(expect.objectContaining({ path: scenePath('Tower') }));
    expect(tabMetaStore.getState().tabs.map((tab) => tab.displayName)).toContain('Crypt');
  });
});
