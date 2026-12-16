// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { TokenStatblockLinkService } from '../../src/app/services/TokenStatblockLinkService';
import { applyLinkChange } from '../../src/app/pixi/token-renderer/statblockTokenSync';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { creatureVault, type CreatureVault } from '../mocks/creatureVault';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const image = 'atlas-vtt/assets/hazlik.webp';
const note = 'Bestiary/Hazlik.md';
const mapPath = 'Maps/Tower.atlasmap';

/** A map with the token placed twice from one linked library token: once named by its statblock, once renamed by the GM. */
async function linkedAndPlaced(): Promise<{ vault: CreatureVault; placed: () => Record<string, Record<string, unknown>> }> {
  const vault = creatureVault();
  vault.files.set(note, '---\nstatblock: true\nname: Hazlik\nhp: 40\n---\n');
  const linked = { kind: 'character', imagePath: image, x: 0, y: 0, statblockPath: note, statblockName: 'Hazlik', difficulty: 'CR 6', hp: { current: 12, max: 40 } };
  vault.files.set(mapPath, JSON.stringify({ version: 4, state: { version: 4, objects: { tokens: {
    t1: { ...linked, id: 't1', name: 'Hazlik' },
    t2: { ...linked, id: 't2', name: 'Hazlik the Red' },
  } } } }));
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.addTokenAsset({ name: 'Hazlik', imagePath: image, statblockPath: note, tags: [], collection: 'Default' });
  return {
    vault,
    placed: () => (JSON.parse(vault.files.get(mapPath)!) as { state: { objects: { tokens: Record<string, Record<string, unknown>> } } }).state.objects.tokens,
  };
}

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  Reflect.set(TokenStatblockLinkService, 'instance', null);
});
afterEach(() => { Reflect.deleteProperty(window, 'FantasyStatblocks'); });

it('leaves every placed token its name when its token is unlinked from the statblock', async () => {
  const { vault, placed } = await linkedAndPlaced();

  await TokenStatblockLinkService.getInstance(vault.app).unlinkToken(image);

  const { t1, t2 } = placed();
  expect(t1?.statblockPath).toBeUndefined();
  expect(t2?.statblockPath).toBeUndefined();
  expect(t1?.name).toBe('Hazlik');
  expect(t2?.name).toBe('Hazlik the Red');
});

it('leaves the tokens of an open map their names when their token is unlinked', () => {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, 'unlink-test');
  store.setState({ mapPath, mapLoaded: true });
  const linked = { kind: 'character', imagePath: image, x: 0, y: 0, statblockPath: note, statblockName: 'Hazlik' } as const;
  const [named, renamed] = store.getState().addTokens([{ ...linked, name: 'Hazlik' }, { ...linked, name: 'Hazlik the Red' }] as never);

  applyLinkChange(store, { type: 'unlinked', tokenImagePath: image, statblockPath: null, previousStatblockPath: note }, () => null);

  const tokens = store.getState().objects.tokens;
  expect(tokens[named!]).toMatchObject({ name: 'Hazlik' });
  expect(tokens[renamed!]).toMatchObject({ name: 'Hazlik the Red' });
  expect(tokens[named!]?.statblockPath).toBeUndefined();
});
