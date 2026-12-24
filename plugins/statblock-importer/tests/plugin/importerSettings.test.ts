import { describe, expect, it } from 'vitest';
import { ImporterSettings, parseSettings } from '../../src/plugin/importerSettings';
import { SIDE_WIDTH } from '../../src/ui/read/sideWidth';
import { STRIP_WIDTH } from '../../src/ui/scan/book/stripWidth';
import { NO_WATCH } from '../../src/library/watchedFolders';

/** Lets the saves asked for go through, one after the other. */
const saves = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const BASE = { stripWidth: STRIP_WIDTH.default, sideWidth: SIDE_WIDTH.default, openLinksInAtlas: true, pageTurnAnimation: true, pageTurnSound: true, watch: NO_WATCH };

describe('the importer\'s settings', () => {
  it('carry a page layout and Zen mode a data file still holds unread, each now the book\'s own', async () => {
    const saved: unknown[] = [];
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({ pageLayout: 'single', bookOnly: true }), saveData: async (data) => void saved.push(data) });
    await settings.load();
    settings.setStripWidth(520);
    expect([Object.keys(settings.getSnapshot()).includes('pageLayout'), Object.keys(settings.getSnapshot()).includes('bookOnly'), saved]).toEqual([false, false, [{ pageLayout: 'single', bookOnly: true, ...BASE, stripWidth: 520 }]]);
  });

  it('read the strip\'s width from the data file, and the default for one too narrow or no number', () => {
    expect(parseSettings({ stripWidth: 520 }).stripWidth).toBe(520);
    for (const raw of [null, { stripWidth: STRIP_WIDTH.min - 1 }, { stripWidth: '520' }, { stripWidth: Number.NaN }, { stripWidth: Number.POSITIVE_INFINITY }]) expect(parseSettings(raw).stripWidth).toBe(STRIP_WIDTH.default);
  });

  it('read and persist the reader sidebar width within bounds, falling back to default for invalid values', async () => {
    expect(parseSettings({ sideWidth: 380 }).sideWidth).toBe(380);
    for (const raw of [null, { sideWidth: SIDE_WIDTH.min - 1 }, { sideWidth: SIDE_WIDTH.max + 1 }, { sideWidth: '380' }, { sideWidth: Number.NaN }]) expect(parseSettings(raw).sideWidth).toBe(SIDE_WIDTH.default);
    const saved: unknown[] = [];
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: async (data) => void saved.push(data) });
    await settings.load();
    settings.setSideWidth(410);
    settings.setSideWidth(410);
    expect(saved).toEqual([{ ...BASE, sideWidth: 410 }]);
  });

  it('keep a new strip width in the data file, once', async () => {
    const saved: unknown[] = [];
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: async (data) => void saved.push(data) });
    await settings.load();
    settings.setStripWidth(520);
    settings.setStripWidth(520);
    expect(saved).toEqual([{ ...BASE, stripWidth: 520 }]);
  });

  it('open book links in Atlas unless the data file says not to, and keep the choice', async () => {
    expect([parseSettings(null).openLinksInAtlas, parseSettings({ openLinksInAtlas: 'no' }).openLinksInAtlas, parseSettings({ openLinksInAtlas: false, pageTurnAnimation: true, pageTurnSound: true, watch: NO_WATCH }).openLinksInAtlas]).toEqual([true, true, false]);
    const saved: unknown[] = [];
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: async (data) => void saved.push(data) });
    await settings.load();
    settings.setOpenLinksInAtlas(false);
    settings.setOpenLinksInAtlas(false);
    expect(saved).toEqual([{ ...BASE, openLinksInAtlas: false }]);
  });

  it('keep the game system the last book was read for, another system too, and none where the data file holds none', async () => {
    for (const raw of [null, {}, { lastSystem: 7 }, { lastSystem: 'builtin:cairn-creature' }, { lastSystem: { kind: 'system', systemId: '' } }]) expect(parseSettings(raw)).not.toHaveProperty('lastSystem');
    const system = { kind: 'system', systemId: 'builtin:lantern' } as const;
    expect([parseSettings({ lastSystem: system }).lastSystem, parseSettings({ lastSystem: { kind: 'another' } }).lastSystem]).toEqual([system, { kind: 'another' }]);
    const saved: unknown[] = [];
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: async (data) => void saved.push(data) });
    await settings.load();
    settings.setLastSystem(system);
    settings.setLastSystem({ ...system });
    settings.setLastSystem({ kind: 'template', templateId: 'builtin:cairn-creature' });
    await saves();
    expect(saved).toEqual([
      { ...BASE, lastSystem: system },
      { ...BASE, lastSystem: { kind: 'template', templateId: 'builtin:cairn-creature' } },
    ]);
  });

  it('turn pages with the leaf and the sound unless the data file switches either off, and keep each choice', async () => {
    for (const raw of [null, {}, { pageTurnAnimation: 'off', pageTurnSound: 0 }]) expect(parseSettings(raw)).toMatchObject({ pageTurnAnimation: true, pageTurnSound: true, watch: NO_WATCH });
    expect(parseSettings({ pageTurnAnimation: false, pageTurnSound: false, watch: NO_WATCH })).toMatchObject({ pageTurnAnimation: false, pageTurnSound: false, watch: NO_WATCH });
    const saved: unknown[] = [];
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: async (data) => void saved.push(data) });
    await settings.load();
    settings.setPageTurnAnimation(false);
    settings.setPageTurnAnimation(false);
    settings.setPageTurnSound(false);
    await saves();
    expect(saved).toEqual([
      { ...BASE, pageTurnAnimation: false, pageTurnSound: true },
      { ...BASE, pageTurnAnimation: false, pageTurnSound: false },
    ]);
  });
});

describe('the watched folders in the settings', () => {
  it('are read from the data file as untrusted data: what is no folder or no file is passed over, a folder once', () => {
    const watch = { folders: [{ path: 'Books', collectionId: 'c1' }, { path: '' }, 'Books', { path: 'Books', collectionId: 'c2' }, { path: 'Shelf', collectionId: 7 }], passedOver: [{ path: 'Books/A.pdf', size: 4, mtime: 9 }, { path: 'Books/B.pdf' }] };
    expect(parseSettings({ watch }).watch).toEqual({ folders: [{ path: 'Books', collectionId: 'c1' }, { path: 'Shelf', collectionId: null }], passedOver: [{ path: 'Books/A.pdf', size: 4, mtime: 9 }] });
    for (const raw of [null, { watch: 'Books' }, { watch: { folders: 'Books' } }]) expect(parseSettings(raw).watch).toEqual(NO_WATCH);
    const sha256 = 'a'.repeat(64);
    expect(parseSettings({ watch: { folders: [], passedOver: [{ path: 'A.pdf', size: 4, mtime: 9, sha256 }, { path: 'B.pdf', size: 4, mtime: 9, sha256: 'abc' }] } }).watch.passedOver).toEqual([{ path: 'A.pdf', size: 4, mtime: 9, sha256 }, { path: 'B.pdf', size: 4, mtime: 9 }]);
  });

  it('are kept as linked, moved and unlinked, a folder linked again taking its new collection, and what one passed over going with it', async () => {
    const saved: unknown[] = [];
    const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: async (data) => void saved.push(data) });
    await settings.load();
    settings.watchFolder('Books', 'c1');
    settings.watchFolder('Books/Old', null);
    settings.watchFolder('Books', 'c2');
    settings.passOver({ path: 'Books/Old/A.pdf', size: 4, mtime: 9 });
    settings.followMove('Books', 'Library');
    expect(settings.getSnapshot().watch).toEqual({ folders: [{ path: 'Library/Old', collectionId: null }, { path: 'Library', collectionId: 'c2' }], passedOver: [{ path: 'Library/Old/A.pdf', size: 4, mtime: 9 }] });
    settings.unwatchFolder('Library/Old');
    settings.unwatchFolder('Library');
    await saves();
    // The first change is saved at once, and the ones made while it was written once it was.
    expect([settings.getSnapshot().watch, saved.length, saved.at(-1)]).toEqual([NO_WATCH, 2, expect.objectContaining({ watch: NO_WATCH })]);
  });
});
