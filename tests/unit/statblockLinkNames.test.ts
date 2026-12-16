// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { StatblockTokenSync } from '../../src/app/plugin/StatblockTokenSync';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { TokenStatblockLinkService } from '../../src/app/services/TokenStatblockLinkService';
import { parseNoteYaml } from '../../src/app/services/noteYaml';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { linkToken } from '../../src/app/statblocks/editor/token-socket/tokenSocketActions';
import type { PaneEditController } from '../../src/app/statblocks/editor/statblock-pane/paneEditContext';
import type { TemplateField } from '../../src/app/statblocks/model/templateTypes';
import { NoteFieldWriter } from '../../src/app/statblocks/notes/NoteFieldWriter';
import { noteYaml } from '../../src/app/statblocks/notes/ownEchoes';
import { readField } from '../../src/app/statblocks/values/fieldValues';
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

/** Obsidian's report of the note as its file reads now: the cache parsed anew, with the text it was parsed from. */
function report(vault: CreatureVault, path: string): void {
  const text = vault.files.get(path) ?? '';
  const frontmatter = parseNoteYaml(noteYaml(text)) as Record<string, unknown>;
  vault.frontmatter[path] = frontmatter;
  vault.metadata.trigger('changed', new TFile(path), text, { frontmatter });
}

/** What the open map's sync still does once a link has reached every map. */
const settled = (): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve, 50); });

const fromCard = async (_vault: CreatureVault, links: Links): Promise<void> => {
  await links.linkTokenToStatblock(image, note, { notice: false });
};

/** A link from a card, and Obsidian's report of the picture it wrote into the note, once the link has named the tokens. */
const fromCardReported = async (vault: CreatureVault, links: Links): Promise<void> => {
  await fromCard(vault, links);
  expect(vault.files.get(note)).toContain(`image: ${image}`);
  await settled();
  report(vault, note);
};

/** A template that keeps the statblock's art under a key of its own. */
const PORTRAIT: TemplateField = { key: 'portrait', label: 'Portrait', type: 'text' };

/** The note's statblock panel as its token socket uses it: the note's values, written through the note writer. */
function panel(vault: CreatureVault): PaneEditController {
  const pane: Pick<PaneEditController, 'app' | 'notePath' | 'read' | 'write'> = {
    app: vault.app,
    notePath: note,
    read: (field) => readField(vault.frontmatter[note] ?? {}, field),
    write: async (_field, patches) => { await NoteFieldWriter.forApp(vault.app).write(note, patches); },
  };
  return pane as PaneEditController;
}

/** A link from the note's token socket, which writes the art under the template's key too, and Obsidian's report of both writes. */
const fromSocketReported = async (vault: CreatureVault): Promise<void> => {
  const [still] = await AssetService.getInstance(vault.app).getTokenAssets();
  await linkToken(panel(vault), PORTRAIT, still!);
  expect(vault.files.get(note)).toContain(`portrait: ${image}`);
  await settled();
  report(vault, note);
};

/** The GM gives the statblock note the art as its picture, which links the art. */
const fromPicture = async (vault: CreatureVault): Promise<void> => {
  addNote(vault, note, { ...vault.frontmatter[note], image });
  report(vault, note);
  await vi.waitFor(() => expect(vault.files.get(closedMap)).toContain(note));
};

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

it('keeps the names a link from a card gave when Obsidian reports the picture the link wrote into the note', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });

  const names = await namesAfterLink(vault, {
    placed: { assetId: still.id, name: 'qa still' },
    renamed: { assetId: still.id, name: 'Captain Vex' },
  }, fromCardReported);

  const expected = { placed: 'Hazlik', renamed: 'Captain Vex' };
  expect(names).toEqual({ closed: expected, open: expected });
});

it('keeps the names a link from the note\'s token socket gave when Obsidian reports the art it wrote into the note', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });

  const names = await namesAfterLink(vault, {
    placed: { assetId: still.id, name: 'qa still' },
    renamed: { assetId: still.id, name: 'Captain Vex' },
  }, fromSocketReported);

  const expected = { placed: 'Hazlik', renamed: 'Captain Vex' };
  expect(names).toEqual({ closed: expected, open: expected });
});

it('keeps the names of the tokens of a statblock whose picture an unlink hands to another of its tokens', async () => {
  const other = 'atlas-vtt/assets/hazlik-red.webp';
  const { vault, still } = await library({ name: 'Hazlik', image });
  const assets = AssetService.getInstance(vault.app);
  await assets.updateAsset(still.id, { statblockPath: note });
  const red = await assets.addTokenAsset({ name: 'qa red', imagePath: other, tags: [], collection: 'Default', statblockPath: note });
  const vex = { id: 'vex', kind: 'character', imagePath: other, assetId: red.id, statblockPath: note, name: 'Captain Vex', x: 0, y: 0 };
  vault.files.set(closedMap, JSON.stringify({ version: 4, state: { version: 4, objects: { tokens: { vex } } } }));
  const links = TokenStatblockLinkService.getInstance(vault.app);
  const store = createViewAtlasStore(vault.app, 'unlink-test');
  store.setState({ mapPath: openMap, mapLoaded: true });
  const sync = new StatblockTokenSync(vault.app, store, links, () => []);
  const [id] = store.getState().addTokens([vex] as never);

  await links.unlinkToken(image, { notice: false });
  expect(vault.files.get(note)).toContain(`image: ${other}`);
  await settled();
  report(vault, note);
  await settled();
  sync.destroy();

  const file = JSON.parse(vault.files.get(closedMap)!) as { state: { objects: { tokens: Record<string, { name?: string }> } } };
  expect({ open: placedOn(store, id), closed: file.state.objects.tokens.vex?.name }).toEqual({ open: 'Captain Vex', closed: 'Captain Vex' });
});

it('renames the tokens at an edit of the GM that Obsidian reports in the seconds after a link', async () => {
  const { vault, still } = await library({ name: 'Hazlik' });
  const edit = async (_vault: CreatureVault, links: Links): Promise<void> => {
    await fromCardReported(vault, links);
    addNote(vault, note, { ...vault.frontmatter[note], name: 'Hazlik the Red' });
    report(vault, note);
  };

  const names = await namesAfterLink(vault, { renamed: { assetId: still.id, name: 'Captain Vex' } }, edit);

  expect(names).toEqual({ closed: { renamed: 'Captain Vex' }, open: { renamed: 'Hazlik the Red' } });
});

it('gives a token of an open map that carried its statblock\'s former name the new one at an edit of the note, also where it was renamed while the map was closed', async () => {
  const { vault, still } = await library({ name: 'Hazlik the Red' });
  const links = TokenStatblockLinkService.getInstance(vault.app);
  const store = createViewAtlasStore(vault.app, 'edit-test');
  store.setState({ mapPath: openMap, mapLoaded: true });
  const sync = new StatblockTokenSync(vault.app, store, links, () => []);
  // Saved while the statblock was still called Hazlik.
  const [id] = store.getState().addTokens([{ id: 't0', kind: 'character', imagePath: image, assetId: still.id, statblockPath: note, name: 'Hazlik', x: 0, y: 0 }] as never);
  // As the map's renderer draws its tokens when it opens.
  await sync.prepareToken(store.getState().objects.tokens[id!]!);

  addNote(vault, note, { statblock: true, hp: 55, name: 'Hazlik the Red' });
  report(vault, note);
  await settled();
  sync.destroy();

  expect(placedOn(store, id)).toBe('Hazlik the Red');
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
