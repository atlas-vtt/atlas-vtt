// @vitest-environment jsdom
import { collectionOnly } from '../mocks/resourceFixtures';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StatblockTokenSync } from '../../src/app/plugin/StatblockTokenSync';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { TokenStatblockLinkService } from '../../src/app/services/TokenStatblockLinkService';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { addNote, creatureVault, type CreatureVault } from '../mocks/creatureVault';

const image = 'atlas-vtt/assets/hazlik.webp';
const note = 'Bestiary/Hazlik.md';
const closedMap = 'Maps/Tower.atlasmap';
const openMap = 'Maps/Open.atlasmap';

type Names = Record<string, string | undefined>;

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  Reflect.set(TokenStatblockLinkService, 'instance', null);
});
afterEach(() => { Reflect.deleteProperty(window, 'FantasyStatblocks'); });

/** A vault with the statblock note `frontmatter` and the library token "qa still" of the art, not linked yet. */
async function library(frontmatter: Record<string, unknown>): Promise<{ vault: CreatureVault; still: TokenAsset }> {
  const vault = creatureVault();
  addNote(vault, note, { statblock: true, hp: 40, ...frontmatter });
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  const still = await assets.addTokenAsset({ name: 'qa still', imagePath: image, tags: [], collection: 'Default' });
  return { vault, still };
}

/**
 * The names `tokens` have once the art is linked to the statblock, placed on a map that is closed
 * and on one that is open while the link is made.
 */
async function namesAfterLink(vault: CreatureVault, tokens: Record<string, Record<string, unknown>>): Promise<{ closed: Names; open: Names }> {
  const placed = Object.entries(tokens).map(([id, token]) => ({ kind: 'character', imagePath: image, x: 0, y: 0, ...token, id }));
  vault.files.set(closedMap, JSON.stringify({ version: 4, state: { version: 4, objects: { tokens: Object.fromEntries(placed.map((token) => [token.id, token])) } } }));
  const links = TokenStatblockLinkService.getInstance(vault.app);
  const store = createViewAtlasStore(vault.app, 'link-test');
  store.setState({ mapPath: openMap, mapLoaded: true });
  const sync = new StatblockTokenSync(vault.app, store, links, () => collectionOnly([]));
  const ids = store.getState().addTokens(placed as never);

  await links.linkTokenToStatblock(image, note, { notice: false });
  await vi.waitFor(() => expect(ids.map((id) => store.getState().objects.tokens[id]?.statblockPath)).toEqual(ids.map(() => note)));
  sync.destroy();

  const file = JSON.parse(vault.files.get(closedMap)!) as { state: { objects: { tokens: Record<string, { name?: string }> } } };
  const open = store.getState().objects.tokens;
  return {
    closed: Object.fromEntries(Object.keys(tokens).map((key) => [key, file.state.objects.tokens[key]?.name])),
    open: Object.fromEntries(Object.keys(tokens).map((key, index) => [key, (open[ids[index]!] as { name?: string } | undefined)?.name])),
  };
}

it('names every placed token by the statblock, also one the GM named', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });

  const names = await namesAfterLink(vault, {
    placed: { assetId: still.id, name: 'qa still' },
    renamed: { assetId: still.id, name: 'Captain Vex' },
    nameless: { assetId: still.id },
  });

  const expected = { placed: 'Hazlik', renamed: 'Hazlik', nameless: 'Hazlik' };
  expect(names).toEqual({ closed: expected, open: expected });
});

it('names a token on a closed map as on an open one: the statblock\'s name trimmed', async () => {
  const { vault, still } = await library({ name: ' Hazlik ' });

  const names = await namesAfterLink(vault, { placed: { assetId: still.id, name: 'qa still' } });

  expect(names).toEqual({ closed: { placed: 'Hazlik' }, open: { placed: 'Hazlik' } });
});

it('leaves every name as it is when the statblock names nothing', async () => {
  const { vault, still } = await library({ name: '' });

  const names = await namesAfterLink(vault, {
    placed: { assetId: still.id, name: 'qa still' },
    nameless: { assetId: still.id },
  });

  const expected = { placed: 'qa still', nameless: undefined };
  expect(names).toEqual({ closed: expected, open: expected });
});
