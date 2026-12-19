// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { atlasDisk, atlasStandIn, type BookProvider } from './atlasApi';

/** The tests' Atlas answers as Atlas's API 0.3 does (`src/app/api/`), where the importer's code depends on it. */

const provider = (more: Partial<BookProvider> = {}): BookProvider => ({
  id: 'atlas-statblock-importer', open: vi.fn(), add: vi.fn(), drop: vi.fn(), status: () => null, subscribe: () => () => undefined, forget: async () => undefined, collectionChanged: vi.fn(), ...more,
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the tests\' Atlas', () => {
  it('lets go of the book provider and every view\'s host when it unloads, and answers every call as an unloaded Atlas', async () => {
    const stand = atlasStandIn();
    stand.api.books.setProvider(provider());
    const [map, start] = [stand.views.open(), stand.views.open('start')];
    const hosts = [];
    for (const view of [map, start]) {
      stand.views.activate(view);
      hosts.push((await stand.api.views.overlayHost())!);
    }
    const gone = hosts.map(() => vi.fn());
    hosts.forEach((host, at) => host.onGone(gone[at]!));
    stand.unload();
    expect([stand.books.provider(), gone.map((listener) => listener.mock.calls.length), hosts.map((host) => host.el.isConnected)]).toEqual([null, [1, 1], [false, false]]);
    await expect(stand.api.views.overlayHost()).resolves.toBeNull();
    await expect(stand.api.libraryTokens.list('c1')).rejects.toThrow('unloaded');
    expect([stand.api.collections.list(), stand.api.collections.defaultId(), stand.api.gameSystems.list(), stand.api.statblocks.templates()]).toEqual([[], null, [], []]);
    stand.api.assetManager.open('books');
    stand.api.assetManager.close();
    expect([stand.opened, stand.closes.count]).toEqual([[], 0]);
  });

  it('calls the provider guarded, its menu only where it is one, and checks what it answers', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stand = atlasStandIn();
    stand.api.books.setProvider(provider({ open: () => { throw new Error('broken'); }, status: () => ({ line: 'Reading', progress: 4 }), menu: 'none' as never }));
    const kept = stand.books.provider()!;
    expect(() => kept.open('a')).not.toThrow();
    expect([kept.status('a'), kept.menu, error.mock.calls.length]).toEqual([{ line: 'Reading', progress: 1 }, undefined, 1]);
  });

  it('takes out with a collection deleted only the registered provider\'s books in it, and has the provider forget only those', async () => {
    const stand = atlasStandIn();
    const forgot: string[] = [];
    const told = provider({ forget: async (id) => { forgot.push(id); } });
    stand.api.books.setProvider(told);
    await Promise.all([stand.api.books.list(), stand.library.read()]);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    for (const [id, owner] of [['a', told.id], ['b', 'another-provider']] as const) stand.books.held.set(id, { id, name: id, collectionId: 'c3', tags: [], coverPath: null, pdfPath: null, provider: owner });
    await stand.books.deleteCollection('c3');
    expect([[...stand.books.held.keys()], forgot]).toEqual([['b'], ['a']]);
  });

  it('places a book named into no collection where its own went in the default collection, and says so as its own placing', async () => {
    const stand = atlasStandIn();
    const told = provider();
    stand.api.books.setProvider(told);
    // Atlas has placed its books anew for the provider (`followCollections`) once it has read them and its library.
    await Promise.all([stand.api.books.list(), stand.library.read()]);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    stand.books.held.set('a', { id: 'a', name: 'Deep Dwellers', collectionId: 'gone', tags: [], coverPath: null, pdfPath: null, provider: told.id });
    await stand.api.books.upsert({ id: 'a', name: 'Deep Dwellers', collectionId: null, coverPath: null, pdfPath: null });
    expect([stand.books.held.get('a')?.collectionId, vi.mocked(told.collectionChanged).mock.calls]).toEqual(['c1', [['a', 'c1', 'atlas']]]);
  });

  it('writes new art over a token\'s art in its assets folder, and to a new file there for the user\'s own picture', async () => {
    const { api } = atlasStandIn();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1]).buffer;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
    await expect(api.libraryTokens.update('t1', { image: jpeg })).resolves.toEqual({ id: 't1', imagePath: 'atlas-vtt/assets/Aboleth_1765900000000_k3j7d1.webp' });
    await expect(api.libraryTokens.update('t2', { image: png })).resolves.toEqual({ id: 't2', imagePath: expect.stringMatching(/^atlas-vtt\/assets\/Bat_\d+_[a-z0-9]+\.webp$/) });
  });

  it('lays a corner room over a map whose online play button shows, none over a start page or where the button is hidden, and lets every onGone listener hear its view close', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stand = atlasStandIn();
    const room = async (): Promise<string | undefined> => (await stand.api.views.overlayHost())?.el.style.getPropertyValue('--atlas-overlay-corner-room');
    expect(await room()).toBe('0px');
    const map = stand.views.open();
    expect(await room()).toBe('59px');
    stand.views.showOnlineButton(map, false);
    expect(await room()).toBe('0px');
    const host = (await stand.api.views.overlayHost())!;
    const later = vi.fn();
    host.onGone(() => { throw new Error('broken'); });
    host.onGone(later);
    stand.closeView();
    expect([later.mock.calls.length, error.mock.calls.length]).toEqual([1, 1]);
  });

  it('brings a map forward before a start page where the active tab is none of its views', async () => {
    const stand = atlasStandIn();
    stand.views.open('start');
    const map = stand.views.open();
    stand.views.open('start');
    stand.closeView();
    await stand.api.views.overlayHost();
    expect(stand.views.front()).toBe(map);
  });
  it('rejects its book calls while it cannot reach its books file, reads it again at the next call, and never again once read', async () => {
    const stand = atlasStandIn();
    stand.api.books.setProvider(provider());
    stand.books.failReads(true);
    const book = { id: 'a', name: 'Deep Dwellers', collectionId: null, coverPath: null, pdfPath: null };
    await expect(stand.api.books.list()).rejects.toThrow('books.json');
    await expect(stand.api.books.upsert(book)).rejects.toThrow('books.json');
    await expect(stand.api.books.remove('a')).rejects.toThrow('books.json');
    stand.books.failReads(false);
    await stand.api.books.upsert(book);
    stand.books.failReads(true);
    await expect(stand.api.books.list()).resolves.toHaveLength(1);
  });

  it('writes nothing for an upsert that changes nothing, so a books file it cannot write does not refuse it', async () => {
    const stand = atlasStandIn();
    stand.api.books.setProvider(provider());
    const book = { id: 'a', name: 'Deep Dwellers', collectionId: 'c3', coverPath: null, pdfPath: null, workedAt: 5 };
    await stand.api.books.upsert(book);
    stand.books.failWrites(true);
    await expect(stand.api.books.upsert({ ...book, collectionId: null })).resolves.toBeUndefined();
    await expect(stand.api.books.upsert({ ...book, workedAt: 6 })).rejects.toThrow('books.json');
  });

  it('places no book anew and tells the provider nothing where it cannot write its books file', async () => {
    const stand = atlasStandIn();
    const told = provider();
    stand.books.held.set('a', { id: 'a', name: 'Deep Dwellers', collectionId: 'gone', tags: [], coverPath: null, pdfPath: null, provider: told.id });
    stand.books.failWrites(true);
    stand.api.books.setProvider(told);
    await new Promise((resolve) => { setTimeout(resolve, 10); });
    expect([stand.books.held.get('a')?.collectionId, vi.mocked(told.collectionChanged).mock.calls]).toEqual(['gone', []]);
  });

  it('keeps in its memory what it cannot write over a newer Atlas\'s books file, which an Atlas loaded anew reads as it was', async () => {
    const disk = atlasDisk();
    disk.books.readOnly = true;
    disk.books.held.set('a', { id: 'a', name: 'Deep Dwellers', collectionId: 'c1', tags: [], coverPath: null, pdfPath: null, provider: 'atlas-statblock-importer' });
    const stand = atlasStandIn({ disk });
    stand.api.books.setProvider(provider());
    await stand.api.books.list();
    await stand.books.move('a', 'c3');
    const kept = stand.books.held.get('a')?.collectionId;
    stand.unload();
    expect([kept, (await atlasStandIn({ disk }).api.books.list())[0]?.collectionId]).toEqual(['c3', 'c1']);
  });

  it('shows the provider\'s name again for a book renamed to nothing, and lists each user\'s name otherwise', async () => {
    const stand = atlasStandIn();
    stand.books.held.set('a', { id: 'a', name: 'Deep Dwellers', collectionId: 'c1', tags: [], coverPath: null, pdfPath: null, provider: 'atlas-statblock-importer' });
    // The Books tab, where a book is renamed, shows once a provider is registered and the books are read.
    stand.api.books.setProvider(provider({ id: 'atlas-statblock-importer' }));
    await stand.api.books.list();
    await stand.books.rename('a', 'My bestiary');
    const named = (await stand.api.books.list())[0]?.name;
    await stand.books.rename('a', '');
    expect([named, (await stand.api.books.list())[0]?.name]).toEqual(['My bestiary', 'Deep Dwellers']);
  });

  it('keeps each onGone given as a listener of its own, opens the asset manager where it was left for a tab it has not, and adds a collection made', async () => {
    const stand = atlasStandIn();
    stand.views.open();
    const host = (await stand.api.views.overlayHost())!;
    const gone = vi.fn();
    host.onGone(gone);
    host.onGone(gone);
    stand.closeView();
    stand.api.assetManager.open('statblocks' as never);
    const made = await stand.api.collections.createWithDialog();
    expect([gone.mock.calls.length, stand.opened, stand.api.collections.list().some((each) => (each as { id: string }).id === (made as { id: string }).id), Object.isFrozen(stand.api.apiVersion), Object.isFrozen(stand.api.books)]).toEqual([2, [undefined], true, true, true]);
  });

  it('stops a call under way at its next await when it unloads, and answers as an unloaded Atlas', async () => {
    const stand = atlasStandIn();
    stand.api.books.setProvider(provider());
    const upsert = stand.api.books.upsert({ id: 'a', name: 'Deep Dwellers', collectionId: null, coverPath: null, pdfPath: null });
    const list = stand.api.books.list();
    const tokens = stand.api.libraryTokens.list('c1');
    stand.unload();
    // Settled together: one awaited alone would leave the others' rejections unhandled meanwhile.
    await Promise.all([
      expect(upsert).rejects.toThrow('Atlas VTT has unloaded.'),
      expect(tokens).rejects.toThrow('Atlas VTT has unloaded.'),
      expect(list).resolves.toEqual([]),
    ]);
    expect([...stand.books.held.keys()]).toEqual([]);
  });
});
