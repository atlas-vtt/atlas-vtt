// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { TokenStatblockLinkService, type LinkChangeEvent } from '../../src/app/services/TokenStatblockLinkService';
import { applyLinkChange } from '../../src/app/pixi/token-renderer/statblockTokenSync';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { addNote, creatureVault, type CreatureVault } from '../mocks/creatureVault';

const image = 'atlas-vtt/assets/hazlik.webp';
const note = 'Bestiary/Hazlik.md';
const mapPath = 'Maps/Tower.atlasmap';

interface Placed {
  vault: CreatureVault;
  assetId: string;
  placed: () => Record<string, Record<string, unknown>>;
}

/**
 * The library token "qa still" linked to the statblock Hazlik and placed on a closed map three times: named by
 * its statblock, renamed by the GM, and named by its statblock but placed from another library token of its art.
 */
async function linkedAndPlaced(): Promise<Placed> {
  const vault = creatureVault();
  addNote(vault, note, { statblock: true, name: 'Hazlik', hp: 40 });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const still = await assets.addTokenAsset({ name: 'qa still', imagePath: image, statblockPath: note, tags: [], collection: 'Default' });
  const copy = await assets.addTokenAsset({ name: 'qa copy', imagePath: image, statblockPath: note, tags: [], collection: 'Default' });
  const linked = { kind: 'character', imagePath: image, x: 0, y: 0, statblockPath: note, difficulty: 'CR 6', hp: { current: 12, max: 40 } };
  vault.files.set(mapPath, JSON.stringify({ version: 4, state: { version: 4, objects: { tokens: {
    t1: { ...linked, id: 't1', assetId: still.id, name: 'Hazlik' },
    t2: { ...linked, id: 't2', assetId: still.id, name: 'Hazlik the Red' },
    t3: { ...linked, id: 't3', assetId: copy.id, name: 'Hazlik' },
  } } } }));
  return {
    vault,
    assetId: still.id,
    placed: () => (JSON.parse(vault.files.get(mapPath)!) as { state: { objects: { tokens: Record<string, Record<string, unknown>> } } }).state.objects.tokens,
  };
}

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  Reflect.set(TokenStatblockLinkService, 'instance', null);
});
afterEach(() => { Reflect.deleteProperty(window, 'FantasyStatblocks'); });

it('gives the tokens of a closed map their library token\'s name back, and leaves a name the GM gave', async () => {
  const { vault, placed } = await linkedAndPlaced();

  await TokenStatblockLinkService.getInstance(vault.app).unlinkToken(image);

  const { t1, t2, t3 } = placed();
  expect(t1?.statblockPath).toBeUndefined();
  expect(t1?.name).toBe('qa still');
  expect(t2?.name).toBe('Hazlik the Red');
  expect(t3?.name).toBe('qa copy');
});

it('names the tokens of an open map as those of a closed map', async () => {
  const { vault, assetId } = await linkedAndPlaced();
  const links = TokenStatblockLinkService.getInstance(vault.app);
  let unlinked: LinkChangeEvent | undefined;
  links.on('link-changed', (event) => { unlinked = event; });
  const store = createViewAtlasStore(vault.app, 'unlink-test');
  store.setState({ mapPath, mapLoaded: true });
  const linked = { kind: 'character', imagePath: image, x: 0, y: 0, statblockPath: note, assetId } as const;
  const [named, renamed, unknown] = store.getState().addTokens([
    { ...linked, name: 'Hazlik' },
    { ...linked, name: 'Hazlik the Red' },
    { ...linked, assetId: undefined, imagePath: image, name: 'Hazlik' },
  ] as never);

  await links.unlinkToken(image);
  applyLinkChange(store, unlinked!, () => null);

  const tokens = store.getState().objects.tokens;
  expect(tokens[named!]).toMatchObject({ name: 'qa still' });
  expect(tokens[named!]?.statblockPath).toBeUndefined();
  expect(tokens[renamed!]).toMatchObject({ name: 'Hazlik the Red' });
  // Without an id it is the first library token of its art
  expect(tokens[unknown!]).toMatchObject({ name: 'qa still' });
});

/** What an unlink leaves of a token's name on a closed map and on an open one, both at `path`. */
async function namesAfterUnlink(vault: CreatureVault, path: string, token: Record<string, unknown>): Promise<{ closed: unknown; open: unknown }> {
  const placed = { kind: 'character', imagePath: image, x: 0, y: 0, statblockPath: note, ...token };
  vault.files.set(path, JSON.stringify({ version: 4, state: { version: 4, objects: { tokens: { t1: { ...placed, id: 't1' } } } } }));
  const links = TokenStatblockLinkService.getInstance(vault.app);
  let unlinked: LinkChangeEvent | undefined;
  links.on('link-changed', (event) => { unlinked = event; });
  const store = createViewAtlasStore(vault.app, 'unlink-test');
  store.setState({ mapPath: path, mapLoaded: true });
  const [id] = store.getState().addTokens([placed] as never);

  await links.unlinkToken(image);
  applyLinkChange(store, unlinked!, () => null);

  const file = JSON.parse(vault.files.get(path)!) as { state: { objects: { tokens: Record<string, { name?: string }> } } };
  return { closed: file.state.objects.tokens.t1?.name, open: store.getState().objects.tokens[id!]?.name };
}

it('reads the statblock\'s name as linking does, trimmed, so a name with spaces around it goes back too', async () => {
  const vault = creatureVault();
  addNote(vault, note, { statblock: true, name: ' Hazlik ', hp: 40 });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const still = await assets.addTokenAsset({ name: 'qa still', imagePath: image, statblockPath: note, tags: [], collection: 'Default' });

  const names = await namesAfterUnlink(vault, mapPath, { assetId: still.id, name: 'Hazlik' });

  expect(names).toEqual({ closed: 'qa still', open: 'qa still' });
});

it('names a token placed without its library token\'s id after the token of its art in the map\'s own collection first', async () => {
  const vault = creatureVault();
  addNote(vault, note, { statblock: true, name: 'Hazlik', hp: 40 });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const second = await assets.createCollection('Second');
  await assets.addTokenAsset({ name: 'qa still', imagePath: image, statblockPath: note, tags: [], collection: 'Default' });
  await assets.addTokenAsset({ name: 'qa second', imagePath: image, statblockPath: note, tags: [], collection: second.id });

  const names = await namesAfterUnlink(vault, `atlas-vtt/collections/${second.id}/scenes/keep.atlasmap`, { name: 'Hazlik' });

  expect(names).toEqual({ closed: 'qa second', open: 'qa second' });
});
