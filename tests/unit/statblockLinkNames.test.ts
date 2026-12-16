// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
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

type Links = TokenStatblockLinkService;

const fromCard = async (_vault: CreatureVault, links: Links): Promise<void> => {
  await links.linkTokenToStatblock(image, note, { notice: false });
};

/** The GM gives the statblock note the art as its picture, which links the art. */
const fromPicture = async (vault: CreatureVault): Promise<void> => {
  addNote(vault, note, { ...vault.frontmatter[note], image });
  vault.metadata.trigger('changed', new TFile(note));
  await vi.waitFor(() => expect(vault.files.get(closedMap)).toContain(note));
};

/** What the open map's sync still does once a link has reached every map. */
const settled = (): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve, 50); });

const placedOn = (store: ReturnType<typeof createViewAtlasStore>, id: string | undefined): string | undefined =>
  (store.getState().objects.tokens[id ?? ''] as { name?: string } | undefined)?.name;

/**
 * The names `tokens` have once the art is linked to the statblock (`link`, from a card unless given),
 * placed on a map that is closed and on one that is open while the link is made.
 */
async function namesAfterLink(vault: CreatureVault, tokens: Record<string, Record<string, unknown>>, link = fromCard): Promise<{ closed: Names; open: Names }> {
  const placed = Object.entries(tokens).map(([id, token]) => ({ kind: 'character', imagePath: image, x: 0, y: 0, ...token, id }));
  vault.files.set(closedMap, JSON.stringify({ version: 4, state: { version: 4, objects: { tokens: Object.fromEntries(placed.map((token) => [token.id, token])) } } }));
  const links = TokenStatblockLinkService.getInstance(vault.app);
  const store = createViewAtlasStore(vault.app, 'link-test');
  store.setState({ mapPath: openMap, mapLoaded: true });
  const sync = new StatblockTokenSync(vault.app, store, links, () => []);
  const ids = store.getState().addTokens(placed as never);

  await link(vault, links);
  await vi.waitFor(() => expect(ids.map((id) => store.getState().objects.tokens[id]?.statblockPath)).toEqual(ids.map(() => note)));
  await settled();
  sync.destroy();

  const file = JSON.parse(vault.files.get(closedMap)!) as { state: { objects: { tokens: Record<string, { name?: string }> } } };
  const open = store.getState().objects.tokens;
  return {
    closed: Object.fromEntries(Object.keys(tokens).map((key) => [key, file.state.objects.tokens[key]?.name])),
    open: Object.fromEntries(Object.keys(tokens).map((key, index) => [key, (open[ids[index]!] as { name?: string } | undefined)?.name])),
  };
}

it('names a token by its statblock while it has its library token\'s name or none, and keeps a name the GM gave', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });

  const names = await namesAfterLink(vault, {
    placed: { assetId: still.id, name: 'qa still' },
    renamed: { assetId: still.id, name: 'Captain Vex' },
    nameless: { assetId: still.id },
  });

  const expected = { placed: 'Hazlik', renamed: 'Captain Vex', nameless: 'Hazlik' };
  expect(names).toEqual({ closed: expected, open: expected });
});

it('names a token on a closed map as on an open one: the statblock\'s name trimmed', async () => {
  const { vault, still } = await library({ name: ' Hazlik ' });

  const names = await namesAfterLink(vault, { placed: { assetId: still.id, name: 'qa still' } });

  expect(names).toEqual({ closed: { placed: 'Hazlik' }, open: { placed: 'Hazlik' } });
});

it('leaves every name as it is when the statblock names nothing', async () => {
  const { vault, still } = await library({ name: '' });

  const names = await namesAfterLink(vault, { placed: { assetId: still.id, name: 'qa still' } });

  expect(names).toEqual({ closed: { placed: 'qa still' }, open: { placed: 'qa still' } });
});

it('links through a note\'s picture with the names a link from a card gives, on open and on closed maps', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });

  const names = await namesAfterLink(vault, {
    placed: { assetId: still.id, name: 'qa still' },
    renamed: { assetId: still.id, name: 'Captain Vex' },
  }, fromPicture);

  const expected = { placed: 'Hazlik', renamed: 'Captain Vex' };
  expect(names).toEqual({ closed: expected, open: expected });
});

it('renames with the statblock the tokens that carried its name and keeps a name the GM gave, from the first edit after the map opened', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });
  const links = TokenStatblockLinkService.getInstance(vault.app);
  const store = createViewAtlasStore(vault.app, 'edit-test');
  store.setState({ mapPath: openMap, mapLoaded: true });
  const sync = new StatblockTokenSync(vault.app, store, links, () => []);
  const placed = ['Hazlik', 'Captain Vex'].map((name, index) => ({ id: `t${index}`, kind: 'character', imagePath: image, assetId: still.id, statblockPath: note, name, x: 0, y: 0 }));
  const ids = store.getState().addTokens(placed as never);
  // As the map's renderer draws its tokens when it opens.
  for (const id of ids) await sync.prepareToken(store.getState().objects.tokens[id]!);

  addNote(vault, note, { statblock: true, hp: 40, name: 'Hazlik the Red' });
  vault.metadata.trigger('changed', new TFile(note));
  await vi.waitFor(() => expect(placedOn(store, ids[0])).toBe('Hazlik the Red'));
  addNote(vault, note, { statblock: true, hp: 40, name: 'Hazlik the Pale' });
  vault.metadata.trigger('changed', new TFile(note));
  await vi.waitFor(() => expect(placedOn(store, ids[0])).toBe('Hazlik the Pale'));
  sync.destroy();

  expect(placedOn(store, ids[1])).toBe('Captain Vex');
});

it('draws a token placed before its art was linked with the name a link gives it', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });
  const links = TokenStatblockLinkService.getInstance(vault.app);
  await links.linkTokenToStatblock(image, note, { notice: false });
  const store = createViewAtlasStore(vault.app, 'draw-test');
  store.setState({ mapPath: openMap, mapLoaded: true });
  const sync = new StatblockTokenSync(vault.app, store, links, () => []);

  const drawn = await Promise.all(['qa still', 'Captain Vex'].map((name, index) =>
    sync.prepareToken({ id: `t${index}`, kind: 'character', imagePath: image, assetId: still.id, name, x: 0, y: 0 } as never)));
  sync.destroy();

  expect(drawn.map((token) => (token as { name?: string }).name)).toEqual(['Hazlik', 'Captain Vex']);
});
