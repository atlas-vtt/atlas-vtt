// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { saveTokenPreviews } from '../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { previewFromEdit, updatedPreview } from '../../src/app/packages/components/asset-manager/token-creator/previewItems';
import type { EditTokenInput, TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';
import { cardRing, ringDefaultsOf } from '../../src/app/ringPanel/cardFrame';
import { holdPicture, keepHeld, releaseHeld } from '../../src/app/ringPanel/heldPictures';
import { lookPictureName } from '../../src/app/services/assetImageFiles';
import { lookPictures } from '../../src/app/tokenLooks/lookPictures';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const notice = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('../../src/app/ui/notice', () => ({ showNotice: notice.show }));

// A background is converted in the image workers, which a test has not.
vi.mock('../../src/app/imageProcessing/imageProcessing', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/app/imageProcessing/imageProcessing')>(),
  optimizeImage: async () => ({ image: { arrayBuffer: async () => new Uint8Array([1, 2]).buffer } }),
}));

const REFUSED = 'The vault is read-only.';

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  notice.show.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:cave');
});

/** Three tokens of the library, opened together to edit, and `save` for their cards. */
async function threeOpened() {
  const { app, files } = createInMemoryApp();
  app.workspace.trigger = vi.fn();
  app.vault.createBinary = vi.fn(async (path: string, data: ArrayBuffer) => { files.set(path, new Uint8Array(data).join(',')); return new TFile(path); });
  const assetService = AssetService.getInstance(app);
  const editTokens: EditTokenInput[] = [];
  for (const [name, tag, size] of [['Orc', 'green', 1], ['Ogre', 'big', 2], ['Imp', 'red', 1]] as const) {
    const imagePath = `atlas-vtt/assets/${name.toLowerCase()}.webp`;
    files.set(imagePath, name);
    const { id } = await assetService.addTokenAsset({ name, imagePath, tags: [tag], collection: 'Default', showRing: true, size });
    editTokens.push({ id, name, imageUrl: `app://${imagePath}`, imagePath, tags: [tag], showRing: true, size });
  }
  const cards = editTokens.map((token): TokenPreview => previewFromEdit(token, (card) => cardRing(card, ringDefaultsOf(app))));
  const onSaved = vi.fn();
  const save = (previews: TokenPreview[], collection = 'Default') => saveTokenPreviews({ app, assetService, mode: 'token', previews, collection, tags: [], editTokens, onSaved, waitForOptimized: async () => undefined });
  const tokens = async (): Promise<TokenAsset[]> => Promise.all(editTokens.map(async ({ id }) => (await assetService.getAssetById(id)) as TokenAsset));
  return { app, assetService, cards, files, save, tokens, onSaved };
}

it('saves every edited token from its own card, whatever order the cards are in', async () => {
  const { cards, save, tokens } = await threeOpened();
  const [orc, ogre, imp] = cards as [TokenPreview, TokenPreview, TokenPreview];
  const oak = { ring: 'atlas:oak' };
  expect(await save([{ ...imp, look: oak }, { ...orc, name: 'Orc chief', look: oak }, { ...ogre, size: 3, look: oak }])).toBe(3);
  expect(await tokens()).toEqual([
    expect.objectContaining({ name: 'Orc chief', tags: ['green'], size: 1, look: oak, imagePath: 'atlas-vtt/assets/orc.webp' }),
    expect.objectContaining({ name: 'Ogre', tags: ['big'], size: 3, look: oak, imagePath: 'atlas-vtt/assets/ogre.webp' }),
    expect.objectContaining({ name: 'Imp', tags: ['red'], size: 1, look: oak, imagePath: 'atlas-vtt/assets/imp.webp' }),
  ]);
});

it('saves the others where one fails, says which, and leaves only that one to try again', async () => {
  const { assetService, cards, save, tokens, onSaved } = await threeOpened();
  const update = assetService.updateAsset.bind(assetService);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(assetService, 'updateAsset').mockImplementation(async (id, updates) => {
    if (id === cards[1]!.id) throw new Error(REFUSED);
    return update(id, updates);
  });
  const renamed = cards.map((card) => ({ ...card, name: `${card.name} II` }));
  expect(await save(renamed)).toBe(2);
  expect((await tokens()).map((token) => token.name)).toEqual(['Orc II', 'Ogre', 'Imp II']);
  expect(notice.show).toHaveBeenCalledExactlyOnceWith(`Ogre II: ${REFUSED}`);
  expect(onSaved).toHaveBeenCalledExactlyOnceWith([cards[0]!.id, cards[2]!.id]);
  // Alone, its reason reaches the creator, which says it in its footer.
  await expect(save([renamed[1]!])).rejects.toThrow(REFUSED);
});

it('moves them to the collection chosen, their edits kept', async () => {
  const { assetService, cards, save, tokens } = await threeOpened();
  const { id: fen } = await assetService.createCollection('Fen');
  expect(await save(cards.map((card) => ({ ...card, size: 2 })), fen)).toBe(3);
  expect((await tokens()).map(({ collection, size }) => [collection, size])).toEqual([[fen, 2], [fen, 2], [fen, 2]]);
});

it('leaves the record of a token alone whose card was not changed', async () => {
  const { assetService, cards, save, tokens } = await threeOpened();
  const update = vi.spyOn(assetService, 'updateAsset');
  expect(await save([cards[0]!, { ...cards[1]!, tags: ['boss'] }, cards[2]!])).toBe(3);
  expect(new Set(update.mock.calls.map(([id]) => id))).toEqual(new Set([cards[1]!.id]));
  expect((await tokens()).map(({ tags }) => tags)).toEqual([['green'], ['boss'], ['red']]);
});

it('stores a background picture given to several tokens once, and takes it back where none of them was saved', async () => {
  const { assetService, cards, files, save, tokens } = await threeOpened();
  const look = { background: { picture: holdPicture(new File(['cave'], 'cave.png', { type: 'image/png' })) } };
  // The creator that stays open holds it on for its cards.
  const close = keepHeld(() => [look.background.picture]);
  const stored = (): string[] => [...files.keys()].filter((path) => path.includes('/look-cave'));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const update = vi.spyOn(assetService, 'updateAsset').mockRejectedValue(new Error(REFUSED));
  expect(await save(cards.map((card) => ({ ...card, look })))).toBe(0);
  expect(stored()).toEqual([]);
  update.mockRestore();
  expect(await save(cards.map((card) => ({ ...card, look })))).toBe(3);
  expect(stored()).toHaveLength(1);
  expect((await tokens()).map((token) => token.look?.background)).toEqual(Array(3).fill({ picture: stored()[0] }));
  close();
});

it('keeps a picture one token gives up and another takes, also where that one is still to be saved', async () => {
  const { assetService, cards, files, save, tokens } = await threeOpened();
  const picture = lookPictureName('cave', 'webp');
  const path = `atlas-vtt/assets/${picture}`;
  files.set(path, 'cave');
  const cave = { background: { picture: path } };
  const [orc, ogre, imp] = cards as [TokenPreview, TokenPreview, TokenPreview];
  await assetService.updateAsset(orc.id, { look: cave });
  await assetService.updateAsset(imp.id, { look: cave });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const update = assetService.updateAsset.bind(assetService);
  const refusing = vi.spyOn(assetService, 'updateAsset').mockImplementation(async (id, updates) => {
    if (id === ogre.id) throw new Error(REFUSED);
    return update(id, updates);
  });
  const bare = { background: null };
  expect(await save([{ ...orc, look: bare }, { ...imp, look: bare }, { ...ogre, look: cave }])).toBe(2);
  expect(files.has(path)).toBe(true);
  refusing.mockRestore();
  expect(await save([{ ...orc, look: bare }, { ...ogre, look: cave }])).toBe(2);
  expect(files.has(path)).toBe(true);
  expect((await tokens())[1]!.look).toEqual(cave);
});

it('stores the picture chosen for many although the view with their cards closes meanwhile', async () => {
  const { cards, save, tokens } = await threeOpened();
  const look = { background: { picture: holdPicture(new File(['cave'], 'cave.png', { type: 'image/png' })) } };
  const saving = save(cards.map((card) => ({ ...card, look })));
  releaseHeld();
  expect(await saving).toBe(3);
  for (const token of await tokens()) expect(lookPictures(token.look)).toEqual([expect.stringContaining('atlas-vtt/assets/look-cave')]);
});

it('keeps the pictures of a record that was changed although writing it failed', async () => {
  const { assetService, cards, files, save, tokens } = await threeOpened();
  const look = { background: { picture: holdPicture(new File(['cave'], 'cave.png', { type: 'image/png' })) } };
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const update = assetService.updateAsset.bind(assetService);
  vi.spyOn(assetService, 'updateAsset').mockImplementation(async (id, updates) => {
    await update(id, updates);
    if ('look' in updates) throw new Error(REFUSED);
  });
  expect(await save(cards.map((card) => ({ ...card, look })))).toBe(0);
  const [picture] = lookPictures((await tokens())[0]!.look);
  expect(files.has(picture!)).toBe(true);
});

it('follows a picture renamed while its token was open', async () => {
  const { assetService, cards, save, tokens } = await threeOpened();
  await assetService.updateAsset(cards[0]!.id, { imagePath: 'atlas-vtt/assets/moved.webp' });
  expect(await save([{ ...cards[0]!, name: 'Orc chief' }])).toBe(1);
  expect((await tokens())[0]).toMatchObject({ name: 'Orc chief', imagePath: 'atlas-vtt/assets/moved.webp' });
});

it('writes each changed token\'s record once rather than twice, and skips library refresh when nothing changed', async () => {
  const { app, assetService, cards, save } = await threeOpened();
  const trigger = vi.mocked(app.workspace.trigger);
  trigger.mockClear();
  const update = vi.spyOn(assetService, 'updateAsset');

  expect(await save(cards)).toBe(3);
  expect(update).not.toHaveBeenCalled();
  expect(trigger).not.toHaveBeenCalledWith('atlas-vtt:refresh-assets');

  const oak = { ring: 'atlas:oak' };
  expect(await save(cards.map((card) => ({ ...card, look: oak })))).toBe(3);
  expect(update).toHaveBeenCalledTimes(3);
  expect(trigger).toHaveBeenCalledWith('atlas-vtt:refresh-assets');
});

it('syncs flipped ring switches to closed map files once per map file across all edited tokens', async () => {
  const { app, cards, files, save } = await threeOpened();
  const mapPath = 'atlas-vtt/maps/dungeon.atlasmap';
  const mapTokens = Object.fromEntries(cards.map((card, index) => [`p${index}`, { id: `p${index}`, assetId: card.id, imagePath: card.artPath, showRing: true }]));
  files.set(mapPath, JSON.stringify({ version: 4, state: { objects: { tokens: mapTokens } } }));
  const process = vi.spyOn(app.vault, 'process');
  const framed = (card: TokenPreview): boolean => cardRing(card, ringDefaultsOf(app)) !== null;

  expect(await save(cards.map((card) => updatedPreview(card, { look: { ring: null }, showRing: false }, framed)))).toBe(3);
  const mapProcesses = process.mock.calls.filter(([file]) => file.path === mapPath);
  expect(mapProcesses).toHaveLength(1);
  const updated = JSON.parse(files.get(mapPath)!) as { state: { objects: { tokens: Record<string, { showRing?: boolean }> } } };
  expect(Object.values(updated.state.objects.tokens).map((token) => token.showRing)).toEqual([false, false, false]);
});

it('skips reading scenes when an edit gives up no look picture', async () => {
  const { app, assetService, cards, files, save } = await threeOpened();
  const bgPath = `atlas-vtt/assets/${lookPictureName('orc', 'webp')}`;
  files.set(bgPath, 'bg');
  await assetService.updateAsset(cards[0]!.id, { look: { background: { picture: bgPath } } });
  const mapPath = 'atlas-vtt/maps/crypt.atlasmap';
  files.set(mapPath, JSON.stringify({ version: 4, state: { objects: { tokens: {} } } }));
  await assetService.addAsset({ type: 'scene', name: 'Crypt', tags: [], collection: 'Default', data: { mapPath } });
  const read = vi.spyOn(app.vault, 'read');
  read.mockClear();

  const updatedCard: TokenPreview = { ...cards[0]!, name: 'Orc boss', look: { background: { picture: bgPath } } };
  expect(await save([updatedCard])).toBe(1);
  expect(read.mock.calls.filter(([file]) => file.path === mapPath)).toHaveLength(0);
});
