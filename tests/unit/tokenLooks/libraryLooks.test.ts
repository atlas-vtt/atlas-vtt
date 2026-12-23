// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AtlasView } from '../../../src/app/atlas-view';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { getDataFilePath } from '../../../src/app/utils/dataFileMigration';
import { LEGACY_INDEX_FILE } from '../../../src/app/services/library/libraryPaths';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { setLibraryTokenRing, setTokenRing } from '../../../src/app/services/tokenRingSync';
import { carryOutAssetDelete, planAssetDelete } from '../../../src/app/services/assetDelete';
import type { TokenLook } from '../../../src/app/tokenLooks/lookTypes';
import { resolveTokenSource } from '../../../src/app/packages/components/asset-manager/utils/tokenSpawnData';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { getHistoryStore } from '../../../src/app/stores/history';
import { shownBuiltInRing } from '../../../src/app/tokenLooks/builtInRings';
import type { LookSubject } from '../../../src/app/tokenLooks/lookSource';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

const ART = 'atlas-vtt/assets/orc.webp';

/** The GM's resolver over the library as `tokenLooksSync` wires it, with the built-in rings alone. */
function resolverOf(assets: AssetService): TokenLookResolver {
  return new TokenLookResolver({
    libraryTokens: () => assets.loadedTokenAssets(),
    onLibraryChange: (listener) => assets.onIndexChanged(listener),
    ring: shownBuiltInRing,
    onRingsChange: () => () => undefined,
    defaultRing: () => 'atlas:iron',
    onDefaultRingChange: () => () => undefined,
    vaultUrl: () => null,
  });
}

const resolvers: TokenLookResolver[] = [];
afterEach(() => {
  for (const resolver of resolvers.splice(0)) resolver.destroy();
});

async function started(seed: Parameters<typeof createInMemoryApp>[0] = { files: { [ART]: 'img' } }): Promise<{ vault: InMemoryApp; assets: AssetService; resolver: TokenLookResolver }> {
  const vault = createInMemoryApp(seed);
  AssetService.resetInstance();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const resolver = resolverOf(assets);
  resolvers.push(resolver);
  return { vault, assets, resolver };
}

describe('a placed token of a ringless library token', () => {
  let vault: InMemoryApp;
  let assets: AssetService;
  let resolver: TokenLookResolver;
  let orc: TokenAsset;

  beforeEach(async () => {
    ({ vault, assets, resolver } = await started());
    await assets.createCollection('fen');
    orc = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], look: { ring: null }, showRing: false });
  });

  it('wears the ring its library token is given later, by sync or by an edit beside the map', async () => {
    const source = await resolveTokenSource({ app: vault.app, assetService: assets } as never, { id: orc.id, name: orc.name, imagePath: orc.imagePath });
    const placed: LookSubject = { id: 'p1', assetId: source!.assetId, imagePath: source!.imagePath, showRing: source!.showRing };
    expect(placed.showRing).toBe(false);
    expect(resolver.shownLook(placed).ring).toBeNull();

    await assets.updateAsset(orc.id, { look: { ring: 'atlas:oak' }, showRing: true });

    expect(resolver.shownLook(placed).ring?.id).toBe('atlas:oak');
  });

  it('keeps wearing it after an undo of a step taken before', async () => {
    const store = createViewAtlasStore(vault.app, `library-looks-${Math.random()}`);
    store.setState({ persistenceEnabled: false });
    getHistoryStore(store)!.getState().clear();
    const [id] = store.getState().addTokens([{ x: 0, y: 0, imagePath: ART, kind: 'character', name: 'Orc', assetId: orc.id, showRing: false }]);
    store.getState().moveToken(id!, 70, 70);
    vault.app.workspace.getLeavesOfType = (() => [{ view: { getStore: () => store } }]) as never;

    await setLibraryTokenRing(vault.app, orc, 'atlas:oak');
    getHistoryStore(store)!.getState().undo();

    expect(resolver.shownLook(tokenOf(store, id!)).ring?.id).toBe('atlas:oak');
  });
});

const tokenOf = (store: ViewAtlasStore, id: string): LookSubject => store.getState().objects.tokens[id]!;

describe('the looks the index holds', () => {
  it('are read field by field from the cache too, so a damaged look never breaks drawing', async () => {
    const cache = {
      version: 2, defaultCollectionId: 'default',
      collections: { default: { id: 'default', uid: 'u1', name: 'default', version: 1, settings: { conditions: [] }, tags: {}, createdAt: 1, modifiedAt: 1 } },
      assets: { t1: { id: 't1', type: 'token', name: 'Orc', imagePath: ART, collection: 'default', tags: [], createdAt: 1, modifiedAt: 1, look: { effects: 'not-an-array', background: 123, colour: '#aa0000' } } },
    };
    const { resolver } = await started({ files: { [getDataFilePath(LEGACY_INDEX_FILE)]: JSON.stringify(cache), [ART]: 'img' } });

    const look = resolver.shownLook({ id: 'p1', assetId: 't1', imagePath: ART });
    expect(look).toMatchObject({ colour: '#aa0000', background: null, effects: [] });
  });

  it('are gone with the library folder, and the tokens drawn anew', async () => {
    const { vault, assets, resolver } = await started();
    await assets.createCollection('fen');
    const orc = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], look: { ring: 'atlas:oak' } });
    const placed: LookSubject = { id: 'p1', assetId: orc.id, imagePath: ART };
    expect(resolver.shownLook(placed).ring?.id).toBe('atlas:oak');
    let told = 0;
    resolver.onChange((change) => { if (change.touches(placed)) told++; });

    for (const path of [...vault.files.keys()]) if (path.startsWith('atlas-vtt/collections/')) vault.files.delete(path);
    for (const folder of [...vault.folders]) if (folder.startsWith('atlas-vtt/collections')) vault.folders.delete(folder);
    await assets.reconcileWithVault();

    expect(await assets.getAssets()).toEqual([]);
    expect(told).toBe(1);
    expect(resolver.shownLook(placed).ring?.id).toBe('atlas:iron');
  });
});

describe('an undo of a step taken on a map before its library token changed', () => {
  let vault: InMemoryApp;
  let assets: AssetService;
  let resolver: TokenLookResolver;

  beforeEach(async () => {
    ({ vault, assets, resolver } = await started());
    await assets.createCollection('fen');
  });

  /** An open map placing `library` by id and once from before tokens named theirs, both moved since: one undo step. */
  function openMap(library: TokenAsset): { store: ViewAtlasStore; ids: string[]; undo: () => LookSubject[] } {
    const store = createViewAtlasStore(vault.app, `library-looks-${Math.random()}`);
    store.setState({ persistenceEnabled: false, mapLoaded: true, mapPath: 'cave.atlasmap' });
    const ids = store.getState().addTokens([
      { x: 0, y: 0, imagePath: ART, kind: 'character', name: 'Orc', assetId: library.id, ...(library.showRing === false && { showRing: false }) },
      { x: 0, y: 0, imagePath: ART, kind: 'character', name: 'Old orc', ...(library.showRing === false && { showRing: false }) },
    ]);
    getHistoryStore(store)!.getState().clear();
    for (const id of ids) store.getState().moveToken(id, 70, 70);
    vault.files.set('cave.atlasmap', JSON.stringify({ version: 4, state: { objects: { tokens: store.getState().objects.tokens } } }));
    const view = Object.setPrototypeOf({ store, file: { path: 'cave.atlasmap' }, temporalCache: new Map(), saveMap: async () => {} }, AtlasView.prototype) as AtlasView;
    vault.app.workspace.getLeavesOfType = (() => [{ view }]) as never;
    return { store, ids, undo: () => {
      getHistoryStore(store)!.getState().undo();
      return ids.map((id) => tokenOf(store, id));
    } };
  }

  const changes: Array<[keyof TokenLook, TokenLook]> = [
    ['ring', { ring: 'atlas:oak' }],
    ['colour', { colour: '#aa0000' }],
    ['background', { background: { colour: '#000000' } }],
    ['art', { art: { picture: 'atlas-vtt/assets/whole.webp', scale: 2, x: 0, y: -0.2 } }],
    ['over', { ring: 'atlas:iron', over: 'top' }],
    ['effects', { effects: [{ picture: 'atlas-vtt/assets/fire.webp', span: 2, at: 'behind' }] }],
  ];

  it.each(changes)('keeps the %s its library token wears now: a placed token stores none of it', async (_field, look) => {
    const orc = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], look: { ring: null }, showRing: false });
    const { undo } = openMap(orc);
    await assets.updateAsset(orc.id, { look, showRing: true });
    const now = resolver.shownLook({ assetId: orc.id, imagePath: ART });

    for (const token of undo()) expect(resolver.shownLook(token)).toEqual(now);
  });

  it('keeps the ring a library token from before looks was switched to beside the map', async () => {
    const orc = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], showRing: false });
    const { undo } = openMap(orc);
    await setTokenRing(vault.app, orc, true);

    for (const token of undo()) expect(resolver.shownLook(token).ring?.id).toBe('atlas:iron');
  });

  it('keeps the look of a deleted library token whose art another keeps', async () => {
    const orc = await assets.addTokenAsset({ name: 'Orc', imagePath: ART, collection: 'fen', tags: [], look: { ring: 'atlas:wood', colour: '#aa0000' } });
    await assets.addTokenAsset({ name: 'Orc archer', imagePath: ART, collection: 'fen', tags: [], look: { ring: 'atlas:oak' } });
    const { undo } = openMap(orc);
    const before = resolver.shownLook({ assetId: orc.id, imagePath: ART });
    await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [orc.id]));

    for (const token of undo()) expect(resolver.shownLook(token)).toEqual(before);
  });
});
