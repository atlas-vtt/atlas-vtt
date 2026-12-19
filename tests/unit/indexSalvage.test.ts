// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const INDEX = 'atlas-vtt/.atlas-data/assets-metadata.json';
const LOOSE_ART = 'atlas-vtt/collections/Monsters/tokens/Marilith_1790083697632_abzonr.webp';

beforeEach(() => {
  AssetService.resetInstance();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

/**
 * The library of the bench: tokens with their record files, a token adopted long ago from loose art (under the id an
 * older Atlas gave it, held by the index alone, as every adopted record is), and a token the index holds newer than
 * its record file. Then a reload cuts the index after them, in the middle of a later token.
 */
async function cutLibrary() {
  const vault = createInMemoryApp({ folders: ['atlas-vtt/collections'], files: { [LOOSE_ART]: 'WEBP', 'atlas-vtt/assets/goblin.webp': 'WEBP' } });
  const assets = AssetService.getInstance(vault.app);
  // The loose art's folder is the collection Monsters, and the check adopts the art.
  await assets.vaultChecked();
  const goblin = await assets.addAsset({ type: 'token', name: 'Goblin', imagePath: 'atlas-vtt/assets/goblin.webp', tags: [], collection: 'Monsters' } as never);
  for (const name of ['Bat', 'Crow', 'Wolf']) await assets.addAsset({ type: 'token', name, imagePath: 'atlas-vtt/assets/goblin.webp', tags: [], collection: 'Monsters' } as never);

  const index = JSON.parse(vault.files.get(INDEX)!);
  const adopted = Object.values(index.assets as Record<string, TokenAsset>).find((asset) => asset.imagePath === LOOSE_ART)!;
  delete index.assets[adopted.id];
  const old = { ...adopted, id: 'token-recovered-14o9ca', createdAt: 1790324078500, modifiedAt: 1790324078500 };
  const ahead = { ...index.assets[goblin.id], statblockPath: 'Bestiary/Goblin.md', modifiedAt: index.assets[goblin.id].modifiedAt + 1000 };
  // The adopted token and the goblin first, as the oldest entries of a library stand first.
  const { [goblin.id]: _goblin, ...rest } = index.assets;
  index.assets = { [old.id]: old, [goblin.id]: ahead, ...rest };
  const text = JSON.stringify(index);
  const tail = text.indexOf('"name":"Wolf"');
  vault.files.set(INDEX, text.slice(0, tail + 5));
  return { ...vault, goblinId: goblin.id, old };
}

it('starts again from what still parses of a cut index: an adopted token keeps its id and dates, and a token keeps what its file lacked', async () => {
  const { app, goblinId, old } = await cutLibrary();
  AssetService.resetInstance();
  const restarted = AssetService.getInstance(app);
  await restarted.vaultChecked();
  const tokens = await restarted.getTokenAssets();
  const fromLooseArt = tokens.filter((token) => token.imagePath === LOOSE_ART);
  expect(fromLooseArt).toEqual([expect.objectContaining({ id: old.id, createdAt: old.createdAt, modifiedAt: old.modifiedAt })]);
  expect(tokens.find((token) => token.id === goblinId)?.statblockPath).toBe('Bestiary/Goblin.md');
  expect(tokens.map((token) => token.name).sort()).toEqual(['Bat', 'Crow', 'Goblin', 'Marilith', 'Wolf']);
});

it('takes from an index cut at any point only entries that are whole there', async () => {
  const { wholeMembers } = await import('../../src/app/services/indexSalvage');
  const index = {
    collections: { Monsters: { id: 'Monsters', name: 'Monsters', uid: 'u1', tags: { 'tokens:x': { id: 'x' } } } },
    assets: {
      a: { id: 'a', type: 'token', name: 'Quote " and \\ slash, {brace} [bracket]', tags: ['a,b'], collection: 'Monsters' },
      b: { id: 'b', type: 'map', name: 'Cave', data: { levels: [{ id: 'l1' }] }, collection: 'Monsters' },
      'c,1': { id: 'c,1', type: 'token', name: 'half { open: "quoted"', tags: [], collection: 'Monsters' },
      d: { id: 'd', type: 'token', name: 'Wolf', tags: [], collection: 'Monsters' },
    },
    version: 2,
  };
  const text = JSON.stringify(index);
  for (let cut = text.indexOf('"assets"'); cut <= text.length; cut++) {
    const salvaged = wholeMembers(text.slice(0, cut));
    expect(salvaged.collections, `cut at ${cut}`).toEqual(index.collections);
    for (const [id, entry] of Object.entries((salvaged.assets ?? {}) as Record<string, unknown>)) {
      expect(entry, `cut at ${cut}`).toEqual(index.assets[id as keyof typeof index.assets]);
    }
  }
  expect(wholeMembers(text)).toEqual(index);
});
