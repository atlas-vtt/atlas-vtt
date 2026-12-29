// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../src/app/services/AssetService';
import { saveTokenPreviews } from '../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { previewFromEdit } from '../../src/app/packages/components/asset-manager/token-creator/previewItems';
import type { EditTokenInput, TokenPreview } from '../../src/app/packages/components/asset-manager/token-creator/types';
import { cardRing, ringDefaultsOf } from '../../src/app/ringPanel/cardFrame';
import { holdPicture } from '../../src/app/ringPanel/heldPictures';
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
  return { assetService, cards, files, save, tokens, onSaved };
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
  const stored = (): string[] => [...files.keys()].filter((path) => path.includes('/look-cave'));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const update = vi.spyOn(assetService, 'updateAsset').mockRejectedValue(new Error(REFUSED));
  expect(await save(cards.map((card) => ({ ...card, look })))).toBe(0);
  expect(stored()).toEqual([]);
  update.mockRestore();
  expect(await save(cards.map((card) => ({ ...card, look })))).toBe(3);
  expect(stored()).toHaveLength(1);
  expect((await tokens()).map((token) => token.look?.background)).toEqual(Array(3).fill({ picture: stored()[0] }));
});
