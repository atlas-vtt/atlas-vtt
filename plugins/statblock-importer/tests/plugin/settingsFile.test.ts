import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App, Notice, Plugin } from 'obsidian';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { memoryAdapter } from '../scanJob/scanFixtures';

const DIR = '.obsidian/plugins/atlas-statblock-importer';
const DATA = `${DIR}/data.json`;

beforeEach(() => {
  (Notice as unknown as { shown: string[] }).shown.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

/** The importer's settings over its data file as Obsidian keeps it, which holds `text` to begin with (none where `null`). */
async function settingsOver(text: string | null): Promise<{ settings: ImporterSettings; disk: ReturnType<typeof memoryAdapter>; plugin: Plugin }> {
  const disk = memoryAdapter();
  if (text !== null) disk.files.set(DATA, text);
  const app = new App();
  app.vault = { adapter: disk, configDir: '.obsidian' } as unknown as App['vault'];
  const plugin = new (class extends Plugin {})(app, { id: 'atlas-statblock-importer', dir: DIR, version: '1.0.0', name: 'Atlas Statblock Importer', minAppVersion: '1.0.0', author: '', description: '' });
  const settings = new ImporterSettings(plugin);
  await settings.load();
  return { settings, disk, plugin };
}

const onDisk = (disk: ReturnType<typeof memoryAdapter>, path = DATA): unknown => JSON.parse(disk.files.get(path) ?? 'null');
const notices = (): string[] => (Notice as unknown as { shown: string[] }).shown;
/** Lets the saves asked for go through. */
const saved = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const WATCHED = { folders: [{ path: 'Books/Monsters', collectionId: 'c1' }], passedOver: [{ path: 'Books/Monsters/Old.pdf', size: 10, mtime: 5, sha256: 'a'.repeat(64) }] };

describe('the importer\'s data file that cannot be read', () => {
  it.each([['cut off', '{"pageLayout":"single","watch":{"folders":[{"path":"Bo'], ['no settings', '[1, 2]']])('is kept aside, %s, and not written over by the next setting changed; the user is told once', async (_why, text) => {
    const { settings, disk } = await settingsOver(text);
    settings.setPageTurnSound(false);
    settings.setStripWidth(520);
    await saved();
    expect([disk.files.get(`${DIR}/data.unreadable.json`), onDisk(disk)]).toEqual([text, expect.objectContaining({ pageTurnSound: false, stripWidth: 520 })]);
    expect(notices()).toEqual(['The importer\'s settings could not be read. They were kept aside in its folder, and it starts on its defaults.']);
  });

  it('that cannot even be read, held by another program, is not written while the importer runs', async () => {
    const disk = memoryAdapter();
    disk.files.set(DATA, '{"bookOnly":true}');
    const read = disk.read.bind(disk);
    disk.read = (path) => (path === DATA ? Promise.reject(new Error('EBUSY: resource busy or locked')) : read(path));
    const app = new App();
    app.vault = { adapter: disk, configDir: '.obsidian' } as unknown as App['vault'];
    const settings = new ImporterSettings(new (class extends Plugin {})(app, { id: 'atlas-statblock-importer', dir: DIR, version: '1.0.0', name: 'Atlas Statblock Importer', minAppVersion: '1.0.0', author: '', description: '' }));
    await settings.load();
    settings.setStripWidth(520);
    await saved();
    expect([disk.files.get(DATA), settings.getSnapshot().stripWidth]).toEqual(['{"bookOnly":true}', 520]);
  });

  it('that is not there, as on the first start, is no such file: nothing is set aside and nothing said', async () => {
    const { settings, disk } = await settingsOver(null);
    settings.setPageTurnSound(false);
    await saved();
    expect([[...disk.files.keys()], notices()]).toEqual([[DATA], []]);
  });
});

describe('the importer\'s data file written by a later version', () => {
  it('keeps what this version does not know, at the top, in the watch and in a watched folder, through a change', async () => {
    const later = { pageLayout: 'single', sidebar: { pinned: true }, watch: { ...WATCHED, folders: [{ ...WATCHED.folders[0], subfolders: false }], schedule: 'hourly' } };
    const { settings, disk } = await settingsOver(JSON.stringify(later));
    settings.setStripWidth(520);
    await saved();
    expect(onDisk(disk)).toMatchObject({ ...later, stripWidth: 520 });
  });
});

describe('a watched folder whose folder or collection is gone', () => {
  it('stays watched for that collection through a load, a change and the folder\'s going', async () => {
    const { settings, disk } = await settingsOver(JSON.stringify({ watch: { folders: [{ path: 'Gone/Folder', collectionId: 'deleted-collection' }], passedOver: [] } }));
    settings.gone('Gone/Folder');
    settings.setPageTurnSound(false);
    await saved();
    expect([settings.getSnapshot().watch.folders, (onDisk(disk) as { watch: unknown }).watch]).toEqual([[{ path: 'Gone/Folder', collectionId: 'deleted-collection' }], { folders: [{ path: 'Gone/Folder', collectionId: 'deleted-collection' }], passedOver: [] }]);
  });
});

describe('settings changed while the data file is written', () => {
  it('end on disk as they end in memory: two changes in one tick, and one made while a save is under way', async () => {
    const { settings, disk } = await settingsOver('{}');
    // The first write takes a while; every write lands when it ends, as a file written in parts does.
    const write = disk.write.bind(disk);
    let writes = 0;
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    disk.write = async (path, data) => {
      if (++writes === 1) await slow;
      return write(path, data);
    };
    settings.setPageTurnAnimation(false);
    await saved();
    settings.setPageTurnSound(false);
    settings.setStripWidth(520);
    await saved();
    release();
    await vi.waitFor(() => expect(onDisk(disk)).toMatchObject({ pageTurnAnimation: false, pageTurnSound: false, stripWidth: 520 }));
    await saved();
    expect(onDisk(disk)).toEqual(JSON.parse(JSON.stringify(settings.getSnapshot())));
  });
});
