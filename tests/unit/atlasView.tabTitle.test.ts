import { describe, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AtlasView } from '../../src/app/atlas-view';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../src/app/storeFactory', () => ({ createViewAtlasStore: vi.fn() }));
vi.mock('../../src/app/stores/history', () => ({ getHistoryStore: () => undefined }));

/** Loads the tower into a view of the cave whose tab keeps the name it read last, as Obsidian's does. */
async function titleAfterLoading(loads: boolean): Promise<string> {
  let open = 'maps/cave.atlasmap';
  const mapService = {
    getCurrentMapFilePath: () => open,
    loadMapFromFile: (_renderer: unknown, file: TFile): Promise<object | null> => {
      if (loads) open = file.path;
      return Promise.resolve(loads ? {} : null);
    },
  };
  const view = Object.setPrototypeOf({
    _serviceManager: { flushSceneThumbnail: vi.fn(), getMapService: () => mapService, getRendererService: () => ({ isInitialized: () => true }) },
    store: { getState: () => ({ setMapLoading: vi.fn() }) },
  }, AtlasView.prototype) as AtlasView;
  let title = view.getDisplayText();
  Object.assign(view, { leaf: { updateHeader: () => { title = view.getDisplayText(); } } });
  await (view as unknown as { performSceneLoad: (file: TFile) => Promise<boolean> }).performSceneLoad(new TFile('maps/tower.atlasmap'));
  return title;
}

describe('the name of Obsidian\'s tab', () => {
  it('follows the scene shown', async () => {
    expect(await titleAfterLoading(true)).toBe('Atlas: tower.atlasmap');
  });

  it('stays while the next scene does not open', async () => {
    expect(await titleAfterLoading(false)).toBe('Atlas: cave.atlasmap');
  });
});
