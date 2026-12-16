// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { AtlasView } from '../../src/app/atlas-view';
import { AssetService, type Asset } from '../../src/app/services/AssetService';
import { carryOutAssetDelete, carryOutCollectionDelete, planAssetDelete, planCollectionDelete } from '../../src/app/services/assetDelete';
import { deleteConfirmation } from '../../src/app/packages/components/asset-manager/utils/deleteConfirmation';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

vi.mock('../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));

/**
 * A token placed on an open scene reaches its file only with the scene's next save. When its art
 * goes to the trash, no open view of a scene that stays keeps it, whether its file places it yet
 * or not, and no undo or redo brings it back; a scene that goes with the delete keeps it.
 */

const GOBLIN = 'atlas-vtt/assets/goblin.webp';
const OPEN = 'Maps/Open.atlasmap';
const LAIR = 'atlas-vtt/collections/Fen/scenes/Lair.atlasmap';
const EMPTY_SCENE = JSON.stringify({ version: 4, state: { objects: { tokens: {} } } });

let vault: InMemoryApp;
let assets: AssetService;

beforeEach(async () => {
  vault = createInMemoryApp({ files: { [GOBLIN]: 'GOBLIN', [OPEN]: EMPTY_SCENE } });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
});

const goblinIn = (collection: string): Promise<Asset> => assets.addTokenAsset({ name: 'Goblin', imagePath: GOBLIN, collection, tags: [] });

/** A view of the scene at `path`, its store as the GM left it, nothing saved since; its tab may name another scene. */
function viewOf(path: string, tab = path): { store: ViewAtlasStore; view: AtlasView } {
  const store = createViewAtlasStore(vault.app, `open-scene-${Math.random()}`);
  store.setState({ persistenceEnabled: false, mapLoaded: true, mapPath: path });
  const view = Object.setPrototypeOf({ store, file: { path: tab }, temporalCache: new Map(), saveMap: async () => {} }, AtlasView.prototype) as AtlasView;
  return { store, view };
}

const showViews = (...views: AtlasView[]): void => {
  vi.mocked(vault.app.workspace.getLeavesOfType).mockReturnValue(views.map((view) => ({ view })) as never);
};

const placeGoblin = (store: ViewAtlasStore): void => store.getState().addTokens([{ id: 'goblin', x: 0, y: 0, imagePath: GOBLIN }]);

/** Every set of tokens the scene shows, now and through every undo and then every redo. */
function everShown(store: ViewAtlasStore): string[][] {
  const shown = (): string[] => Object.keys(store.getState().objects.tokens);
  const seen = [shown()];
  const { undo, redo } = store.temporal.getState();
  while (store.temporal.getState().pastStates.length > 0) { undo(); seen.push(shown()); }
  while (store.temporal.getState().futureStates.length > 0) { redo(); seen.push(shown()); }
  return seen;
}

it('takes a placement the scene has not saved yet off the open scene, and the confirmation names the scene', async () => {
  const goblin = await goblinIn(AssetService.defaultCollectionId());
  const { store, view } = viewOf(OPEN);
  showViews(view);
  placeGoblin(store);

  const plan = await planAssetDelete(vault.app, assets, [goblin.id]);
  await carryOutAssetDelete(vault.app, assets, plan);

  expect([deleteConfirmation(plan).message].flat()).toContain('Placed on 1 map: “Open”. Those tokens will be removed from the map.');
  expect(vault.files.has(GOBLIN)).toBe(false);
  expect(everShown(store).flat()).not.toContain('goblin');
});

it('takes a placement made while the confirmation was open off the open scene', async () => {
  const goblin = await goblinIn(AssetService.defaultCollectionId());
  const { store, view } = viewOf(OPEN);
  showViews(view);
  const plan = await planAssetDelete(vault.app, assets, [goblin.id]);
  placeGoblin(store);

  await carryOutAssetDelete(vault.app, assets, plan);

  expect(everShown(store).flat()).not.toContain('goblin');
});

it('takes the placement off every view of the scene', async () => {
  const goblin = await goblinIn(AssetService.defaultCollectionId());
  const first = viewOf(OPEN);
  const second = viewOf(OPEN);
  showViews(first.view, second.view);
  placeGoblin(first.store);
  placeGoblin(second.store);
  vault.files.set(OPEN, JSON.stringify({ version: 4, state: { objects: first.store.getState().objects } }));

  await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [goblin.id]));

  expect([everShown(first.store).flat(), everShown(second.store).flat()]).toEqual([[], []]);
});

it('leaves an open scene that goes with the delete as it is', async () => {
  await assets.createCollection('Fen');
  await goblinIn('Fen');
  vault.files.set(LAIR, EMPTY_SCENE);
  await assets.addAsset({ type: 'scene', name: 'Lair', collection: 'Fen', tags: [], data: { mapPath: LAIR } });
  const { store, view } = viewOf(LAIR);
  showViews(view);
  placeGoblin(store);

  await carryOutCollectionDelete(vault.app, assets, ['Fen'], await planCollectionDelete(vault.app, assets, ['Fen']));

  expect(Object.keys(store.getState().objects.tokens)).toEqual(['goblin']);
});

const PLACING_SCENE = JSON.stringify({ version: 4, state: { objects: { tokens: { goblin: { id: 'goblin', x: 0, y: 0, imagePath: GOBLIN } } } } });
const OTHER = 'Maps/Other.atlasmap';

const tokensIn = (path: string): Record<string, unknown> => (JSON.parse(vault.files.get(path)!) as { state: { objects: { tokens: Record<string, unknown> } } }).state.objects.tokens;

/**
 * A view still loading the scene at `path`: its store bound to the scene, not saved while it loads,
 * and its load, run again, reading the file as it is then.
 */
function loadingViewOf(path: string): { store: ViewAtlasStore; view: AtlasView } {
  const { store, view } = viewOf(path);
  store.setState({ mapLoaded: false });
  view.reloadActiveScene = async (rewrite) => {
    await rewrite(vault.app.vault.getFileByPath(path)!);
    store.setState((state) => ({ mapLoaded: true, objects: { ...state.objects, tokens: tokensIn(path) as typeof state.objects.tokens } }));
  };
  return { store, view };
}

it('takes the placement out of a scene whose view has not read it yet, so the load finishes without it', async () => {
  const goblin = await goblinIn(AssetService.defaultCollectionId());
  vault.files.set(OPEN, PLACING_SCENE);
  const { store, view } = loadingViewOf(OPEN);
  showViews(view);

  await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [goblin.id]));

  expect(tokensIn(OPEN)).toEqual({});
  expect(store.getState().objects.tokens).toEqual({});
});

it('takes the placement out of a scene whose view read it and does not save yet, so the load finishes without it', async () => {
  const goblin = await goblinIn(AssetService.defaultCollectionId());
  vault.files.set(OPEN, PLACING_SCENE);
  const { store, view } = loadingViewOf(OPEN);
  placeGoblin(store);
  showViews(view);

  await carryOutAssetDelete(vault.app, assets, await planAssetDelete(vault.app, assets, [goblin.id]));

  expect(tokensIn(OPEN)).toEqual({});
  expect(store.getState().objects.tokens).toEqual({});
});

it('goes by the scene a view\'s store holds, not by its tab', async () => {
  const goblin = await goblinIn(AssetService.defaultCollectionId());
  vault.files.set(OTHER, EMPTY_SCENE);
  const { store, view } = viewOf(OPEN, OTHER);
  showViews(view);
  placeGoblin(store);

  const plan = await planAssetDelete(vault.app, assets, [goblin.id]);
  await carryOutAssetDelete(vault.app, assets, plan);

  expect([deleteConfirmation(plan).message].flat()).toContain('Placed on 1 map: “Open”. Those tokens will be removed from the map.');
  expect(everShown(store).flat()).not.toContain('goblin');
  expect(vault.files.get(OTHER)).toBe(EMPTY_SCENE);
});

it('strips a scene that stays and leaves one that goes, whatever their views\' tabs name', async () => {
  await assets.createCollection('Fen');
  await goblinIn('Fen');
  vault.files.set(LAIR, EMPTY_SCENE);
  await assets.addAsset({ type: 'scene', name: 'Lair', collection: 'Fen', tags: [], data: { mapPath: LAIR } });
  const onOpen = viewOf(OPEN, LAIR);
  const onLair = viewOf(LAIR, OPEN);
  showViews(onOpen.view, onLair.view);
  placeGoblin(onOpen.store);
  placeGoblin(onLair.store);

  await carryOutCollectionDelete(vault.app, assets, ['Fen'], await planCollectionDelete(vault.app, assets, ['Fen']));

  expect(Object.keys(onOpen.store.getState().objects.tokens)).toEqual([]);
  expect(Object.keys(onLair.store.getState().objects.tokens)).toEqual(['goblin']);
});
