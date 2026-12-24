// @vitest-environment jsdom
import { App, type Plugin, type Setting } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { ImporterSettingTab, type WatchCollections } from '../../src/plugin/ImporterSettingTab';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { Setting as SettingRow } from '../mocks/obsidian';

interface ListRows {
  readonly type: string;
  readonly items: readonly { readonly name: string; readonly desc: string }[];
}

/** The watched folders as Obsidian last took them from the tab, as path and collection. */
function listed(tab: ImporterSettingTab): string[] {
  const list = (tab as unknown as { settingItems: ListRows[] }).settingItems.find((item) => item.type === 'list');
  return list?.items.map((item) => `${item.name} → ${item.desc}`) ?? [];
}

/** The tab as the plugin adds it: Obsidian takes its rows at once, before the settings have been read. */
function addedTab(stored: unknown, collections: () => WatchCollections = () => ({ list: [], defaultId: null })): { tab: ImporterSettingTab; settings: ImporterSettings; read: Promise<void>; tellCollections: () => void } {
  const settings = new ImporterSettings({ loadData: () => Promise.resolve(stored), saveData: () => Promise.resolve() });
  const tab = new ImporterSettingTab(new App() as never, {} as Plugin, settings, collections);
  tab.update();
  const listeners = new Set<() => void>();
  tab.follow((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
  return { tab, settings, read: settings.load(), tellCollections: () => listeners.forEach((listener) => listener()) };
}

describe('the settings tab\'s watched folders', () => {
  it('list the folders the data file holds once it is read, though the tab was added before', async () => {
    const { tab, read } = addedTab({ watch: { folders: [{ path: 'Books', collectionId: null }, { path: 'Shelf', collectionId: null }] } });
    await read;
    expect(listed(tab)).toEqual(['Books → Default collection', 'Shelf → Default collection']);
  });

  it('follow a folder linked or unlinked anywhere, the Books tab\'s picker as much as the tab itself, and one moved', async () => {
    const { tab, settings, read } = addedTab({});
    await read;
    settings.watchFolder('Books', null);
    settings.watchFolder('Shelf', null);
    expect(listed(tab)).toEqual(['Books → Default collection', 'Shelf → Default collection']);
    settings.followMove('Shelf', 'Library/Shelf');
    settings.unwatchFolder('Books');
    expect(listed(tab)).toEqual(['Library/Shelf → Default collection']);
  });

  it('name a folder\'s collection as Atlas lists it once Atlas tells of its collections', async () => {
    let list: WatchCollections['list'] = [];
    const { tab, read, tellCollections } = addedTab({ watch: { folders: [{ path: 'Books', collectionId: 'c1' }] } }, () => ({ list, defaultId: null }));
    await read;
    list = [{ id: 'c1', name: 'Cairn', systemId: null, roles: null }];
    tellCollections();
    expect(listed(tab)).toEqual(['Books → Cairn']);
  });
});

describe('a watched folder\'s button in the settings', () => {
  it('is named for what it does, stopping the watch, and stops it alone', async () => {
    const { tab, settings, read } = addedTab({ watch: { folders: [{ path: 'Books', collectionId: null }, { path: 'Shelf', collectionId: null }] } });
    await read;
    const list = (tab as unknown as { settingItems: { type: string; onDelete?: unknown; items: { render?: (setting: Setting) => void }[] }[] }).settingItems.find((item) => item.type === 'list');
    const row = new SettingRow();
    list?.items[0]?.render?.(row as unknown as Setting);
    expect([list?.onDelete, row.buttons.map((button) => button.tooltip)]).toEqual([undefined, ['Stop watching']]);
    row.buttons[0]?.handler?.();
    expect(settings.getSnapshot().watch.folders.map((folder) => folder.path)).toEqual(['Shelf']);
  });
});
