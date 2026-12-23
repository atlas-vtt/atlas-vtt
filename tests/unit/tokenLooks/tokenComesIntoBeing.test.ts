// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { partyOf } from '../../../src/app/campaigns/campaignParty';
import { collectMapObjects } from '../../../src/app/clipboard/mapObjectContent';
import { duplicateSelection } from '../../../src/app/clipboard/mapClipboardActions';
import { levelObjects } from '../../../src/app/levels/levelObjects';
import { resolveTokenSource } from '../../../src/app/packages/components/asset-manager/utils/tokenSpawnData';
import { copyDragSelection } from '../../../src/app/pixi/token-renderer/dragCopy';
import { placedChange } from '../../../src/app/ringPanel/placedLook';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { TokenLookResolver } from '../../../src/app/services/tokenLooks/TokenLookResolver';
import { createViewAtlasStore, type ViewAtlasStore } from '../../../src/app/storeFactory';
import { getHistoryStore } from '../../../src/app/stores/history';
import { installLookSource, lookSource } from '../../../src/app/tokenLooks/lookSource';
import type { TokenEntity, TokenInput } from '../../../src/app/types';
import { mapTokens } from '../../../src/app/tokens/offMap';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/**
 * Every way a placed token comes into being or changes, with its library token's ring set, changed and deleted, and
 * the default ring changed and set to none: each shows what its library token, its own changes and the default say.
 */

const ART = 'atlas-vtt/assets/bandit.webp';

let app: ReturnType<typeof createInMemoryApp>['app'];
let assets: AssetService;
let rings: RingLibrary;
let bandit: TokenAsset;
let bone: string;
let defaultRing: string | null;
const defaultListeners = new Set<() => void>();
let restore: () => void;

const setDefault = (id: string | null): void => {
  defaultRing = id;
  for (const listener of defaultListeners) listener();
};

beforeEach(async () => {
  ({ app } = createInMemoryApp({ files: { [ART]: 'BANDIT' } }));
  AssetService.resetInstance();
  assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('Fen');
  rings = RingLibrary.forApp(app);
  await rings.load();
  bone = (await rings.add({ name: 'Bone', picture: 'bone.webp', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour' }, { 'bone.webp': new TextEncoder().encode('BONE').buffer as ArrayBuffer })).ring.id;
  bandit = await assets.addTokenAsset({ name: 'Bandit', imagePath: ART, collection: 'Fen', tags: [], showRing: true, look: { ring: bone, colour: '#e93147' } });
  defaultRing = 'atlas:iron';
  restore = installLookSource(new TokenLookResolver({
    libraryTokens: () => assets.loadedTokenAssets(),
    onLibraryChange: (listener) => assets.onIndexChanged(listener),
    ring: (id) => rings.get(id)?.shown ?? null,
    onRingsChange: (listener) => rings.onChange(listener),
    defaultRing: () => defaultRing,
    onDefaultRingChange: (listener) => { defaultListeners.add(listener); return () => defaultListeners.delete(listener); },
    vaultUrl: () => null,
  }));
});

afterEach(() => {
  restore();
  rings.destroy();
  defaultListeners.clear();
});

/** A map with the bandit placed as the asset manager places it (`resolveTokenSource`), and its id. */
async function placed(): Promise<{ store: ViewAtlasStore; id: string }> {
  const store = createViewAtlasStore(app, `come-${Math.random()}`);
  store.setState({ persistenceEnabled: false, activeTool: 'select' });
  const source = await resolveTokenSource({ app, view: null, assetService: assets, random: Math.random }, { id: bandit.id, name: 'Bandit' });
  const [id] = store.getState().addTokens([{ kind: 'character', name: 'Bandit', x: 0, y: 0, ...source } as TokenInput]);
  return { store, id: id! };
}

const tokensOf = (store: ViewAtlasStore): TokenEntity[] => Object.values(mapTokens(levelObjects(store.getState())));
const ringsOf = (store: ViewAtlasStore): (string | null)[] => tokensOf(store).map((token) => lookSource.shownLook(token).ring?.id ?? null);

describe('a token placed from the library', () => {
  it('copies nothing of the look but the switch older versions read, and follows its library token', async () => {
    const { store, id } = await placed();
    const token = mapTokens(levelObjects(store.getState()))[id]!;
    expect(token).toMatchObject({ assetId: bandit.id, showRing: true });
    expect(token.look).toBeUndefined();
    expect(lookSource.shownLook(token)).toMatchObject({ ring: { id: bone }, colour: '#e93147' });
  });
});

describe('copies of a placed token: duplicate, Alt-drag, copy and paste', () => {
  async function copies(): Promise<ViewAtlasStore> {
    const { store, id } = await placed();
    // A change of its own, which every copy takes along
    store.getState().updateTokens([{ id, changes: placedChange(mapTokens(levelObjects(store.getState()))[id]!, { background: null }, bandit.look) }]);
    store.getState().setSelection([id]);
    duplicateSelection(store);
    copyDragSelection(store, [id], { [id]: { x: 0, y: 0 } });
    store.getState().insertMapObjects(collectMapObjects(levelObjects(store.getState()), [id]));
    return store;
  }

  it('take the token\'s own changes and its library token along', async () => {
    const store = await copies();
    const tokens = tokensOf(store);
    expect(tokens).toHaveLength(4);
    for (const token of tokens) expect(token).toMatchObject({ assetId: bandit.id, look: { background: null } });
    expect(ringsOf(store)).toEqual([bone, bone, bone, bone]);
  });

  it('follow a change of the library token\'s ring, and the default ring once it is deleted', async () => {
    const store = await copies();
    await assets.updateAsset(bandit.id, { look: { ...bandit.look, ring: 'atlas:oak' } });
    expect(ringsOf(store)).toEqual(Array(4).fill('atlas:oak'));
    await assets.updateAsset(bandit.id, { look: { ...bandit.look, ring: bone } });
    await rings.remove(bone);
    expect(ringsOf(store)).toEqual(Array(4).fill('atlas:iron'));
    setDefault('atlas:wood');
    expect(ringsOf(store)).toEqual(Array(4).fill('atlas:wood'));
    // A default of none: a ring that is gone shows none
    setDefault(null);
    expect(ringsOf(store)).toEqual(Array(4).fill(null));
  });
});

describe('a library token without a ring of its own', () => {
  it('has every placed token and copy follow the default ring, also to none', async () => {
    await assets.updateAsset(bandit.id, { look: undefined });
    const { store } = await placed();
    store.getState().setSelection(Object.keys(mapTokens(levelObjects(store.getState()))));
    duplicateSelection(store);
    expect(ringsOf(store)).toEqual(['atlas:iron', 'atlas:iron']);
    setDefault('atlas:oak');
    expect(ringsOf(store)).toEqual(['atlas:oak', 'atlas:oak']);
    setDefault(null);
    expect(ringsOf(store)).toEqual([null, null]);
  });
});

describe('undo and redo', () => {
  it('take a ring chosen in the panel back and bring it again, the switch older versions read with it', async () => {
    const { store, id } = await placed();
    const history = getHistoryStore(store)!.getState();
    const token = (): TokenEntity => mapTokens(levelObjects(store.getState()))[id]!;
    store.getState().updateTokens([{ id, changes: placedChange(token(), { ring: null }, bandit.look) }]);
    expect(token()).toMatchObject({ look: { ring: null }, showRing: false });
    expect(lookSource.shownLook(token()).ring).toBeNull();
    history.undo();
    expect(token().look).toBeUndefined();
    expect(token().showRing).toBe(true);
    expect(lookSource.shownLook(token()).ring?.id).toBe(bone);
    getHistoryStore(store)!.getState().redo();
    expect(lookSource.shownLook(token()).ring).toBeNull();
  });
});

describe('the campaign\'s party', () => {
  it('shows a player character as its token on the scene shows it, with the library token\'s ring', async () => {
    await assets.updateAsset(bandit.id, { playerCharacter: true });
    const { store } = await placed();
    const [member] = partyOf(tokensOf(store), assets.loadedTokenAssets());
    expect(lookSource.shownLook(member!.token)).toMatchObject({ ring: { id: bone }, colour: '#e93147' });
    await assets.updateAsset(bandit.id, { look: { ring: 'atlas:oak' } });
    expect(lookSource.shownLook(member!.token).ring?.id).toBe('atlas:oak');
  });
});
