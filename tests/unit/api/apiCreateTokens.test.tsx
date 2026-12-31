// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, TokenForCreator, TokenMadeByGm } from '../../../src/app/api/apiTypes';
import { creatorDraft, discardCreatorDrafts, hasUnsettledPreviews, keepCreatorDraft, keepUnsettledPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { previewFromFile } from '../../../src/app/packages/components/asset-manager/token-creator/previewItems';
import type { SaveTokenPreviewsOptions } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { AssetRegistrationUncertainError } from '../../../src/app/services/assetRegistrationRecovery';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { removeHostedDialogs } from '../../../src/app/statblocks/editor/hostedDialog';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubLayout } from '../../mocks/jsdomLayout';

/** A PNG's header: all that is read of it here. */
function pngBytes(width: number, height: number): ArrayBuffer {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  bytes.set([8, 6], 24);
  return bytes.buffer;
}

const fake = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews', () => ({ saveTokenPreviews: fake.save }));
stubLayout({ width: 800, height: 600 });

/** Registers a token for each card but those of `leaves`, as the creator's save does; its images are not converted here. */
const saving = (leaves: readonly string[] = []) => async ({ previews, assetService, collection, onSaved, onCreated }: SaveTokenPreviewsOptions): Promise<number> => {
  const kept = previews.filter(({ name }) => !leaves.includes(name));
  for (const { id, name, tags } of kept) {
    const token = await assetService.addTokenAsset({ name, imagePath: `atlas-vtt/assets/${name}.webp`, tags: tags ?? [], collection, showRing: true });
    onCreated?.([{ id, token }]);
  }
  onSaved?.(kept.map(({ id }) => id));
  return kept.length;
};

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  fake.save.mockReset();
  fake.save.mockImplementation(saving());
});
afterEach(() => {
  act(() => { removeHostedDialogs(); });
  cleanup();
  discardCreatorDrafts();
  vi.unstubAllGlobals();
});

async function atlas(): Promise<{ api: AtlasApi; assets: AssetService; caves: string; marsh: string; unload: () => void }> {
  const { app } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const [caves, marsh] = [(await assets.createCollection('Caves')).id, (await assets.createCollection('Marsh')).id];
  let running: App | null = app;
  return { api: createAtlasApi(app, () => running, '1.0.0'), assets, caves, marsh, unload: () => { running = null; act(() => { removeHostedDialogs(); }); } };
}

const token = (name: string, more: Partial<TokenForCreator> = {}): TokenForCreator => ({ name, image: pngBytes(4, 4), ...more });
const creator = (): HTMLElement | null => document.querySelector('[data-token-creator]');
const names = (): string[] => screen.queryAllByRole<HTMLInputElement>('textbox', { name: 'Token name' }).map((field) => field.value);
const press = (name: string | RegExp): Promise<void> => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const tokensIn = async (assets: AssetService): Promise<string[]> => (await assets.getTokenAssets()).map(({ name }) => name);

async function opened(api: AtlasApi, tokens: readonly TokenForCreator[], collectionId?: string): Promise<{ readonly answer: Promise<readonly (TokenMadeByGm | null)[]> }> {
  let answer!: Promise<readonly (TokenMadeByGm | null)[]>;
  await act(async () => { answer = api.assetManager.createTokens(tokens, collectionId); });
  await waitFor(() => expect(names()).toHaveLength(tokens.length));
  return { answer };
}

it('opens the token creator to create, with nothing in the library until Create is pressed', async () => {
  const { api, assets, marsh } = await atlas();
  const { answer } = await opened(api, [token('Orc', { tags: ['Deep Dwellers'], key: 'books|orc', playerCharacter: true }), token('Ogre')], marsh);
  expect(screen.getByRole('heading', { name: 'Create tokens' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Update/ })).toBeNull();
  // Only what the plugin handed over is made: nothing is added to it.
  expect(screen.queryByText('Add images')).toBeNull();
  expect([names(), await tokensIn(assets)]).toEqual([['Orc', 'Ogre'], []]);
  await press(/^Create/);
  const made = await answer;
  expect(await tokensIn(assets)).toEqual(['Orc', 'Ogre']);
  expect(made.map((each) => each && [each.name, each.collectionId, each.imagePath])).toEqual([['Orc', marsh, 'atlas-vtt/assets/Orc.webp'], ['Ogre', marsh, 'atlas-vtt/assets/Ogre.webp']]);
  expect((await assets.getAssetById(made[0]!.id))?.tags).toEqual(['Deep Dwellers']);
  const { previews } = (fake.save.mock.calls[0] as [SaveTokenPreviewsOptions])[0];
  expect(previews.map(({ key, playerCharacter }) => [key, playerCharacter])).toEqual([['books|orc', true], [undefined, undefined]]);
});

it('makes nothing where it is closed, and leaves the draft of the asset manager\'s own creator alone', async () => {
  const { api, assets } = await atlas();
  const own = { previews: [previewFromFile(new File(['art'], 'Mine.png', { type: 'image/png' }))], conversions: new Map() };
  keepCreatorDraft('token', own);
  const { answer } = await opened(api, [token('Orc')]);
  expect(names()).toEqual(['Orc']);
  await press('Cancel');
  await expect(answer).resolves.toEqual([null]);
  expect([await tokensIn(assets), creatorDraft('token')]).toEqual([[], own]);
});

it('answers null for a card taken out and one that could not be saved, in the order given', async () => {
  const { api } = await atlas();
  fake.save.mockImplementation(saving(['Imp']));
  const { answer } = await opened(api, [token('Orc'), token('Ogre'), token('Imp')]);
  await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /Remove/ }).find((button) => button.closest('.atlas-token-card'))!); });
  expect(names()).toEqual(['Ogre', 'Imp']);
  await press(/^Create/);
  // The one that failed stays for another try.
  expect(names()).toEqual(['Imp']);
  await press('Cancel');
  expect((await answer).map((each) => each?.name ?? null)).toEqual([null, 'Ogre', null]);
});

it('closes once every card is taken out', async () => {
  const { api } = await atlas();
  const { answer } = await opened(api, [token('Orc'), token('Ogre')]);
  await act(async () => { fireEvent.click(document.querySelector('.atlas-token-creator__danger')!); });
  await expect(answer).resolves.toEqual([null, null]);
});

it('opens nothing for no tokens, bad ones, an unknown collection, or over another creator', async () => {
  const { api, caves } = await atlas();
  await expect(api.assetManager.createTokens([])).resolves.toEqual([]);
  await expect(api.assetManager.createTokens('orc' as never)).rejects.toThrow('assetManager.createTokens: tokens is no list');
  await expect(api.assetManager.createTokens([token('')])).rejects.toThrow('assetManager.createTokens: the token has no name');
  await expect(api.assetManager.createTokens([token('Orc')], 'gone')).rejects.toThrow('the library has no collection gone');
  expect(creator()).toBeNull();
  const { answer } = await opened(api, [token('Orc')], caves);
  await expect(api.assetManager.createTokens([token('Ogre')])).resolves.toEqual([null]);
  await press('Cancel');
  await answer;
});

it('goes with Atlas, and opens nothing once Atlas unloaded', async () => {
  const { api, unload } = await atlas();
  const { answer } = await opened(api, [token('Orc')]);
  unload();
  await expect(answer).resolves.toEqual([null]);
  expect(creator()).toBeNull();
  await expect(api.assetManager.createTokens([token('Orc')])).resolves.toEqual([]);
});

it('shows a card for each of two tokens that link the same statblock', async () => {
  const { api } = await atlas();
  const { answer } = await opened(api, [token('Ogre', { statblockPath: 'Bestiary/Ogre.md' }), token('Enraged Ogre', { statblockPath: 'Bestiary/Ogre.md' })]);
  expect(names()).toEqual(['Ogre', 'Enraged Ogre']);
  await press('Cancel');
  await answer;
});

it('writes a tag typed there into no collection until Create is pressed', async () => {
  const { api, assets, caves } = await atlas();
  const { answer } = await opened(api, [token('Orc')], caves);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Add tags' }), { key: 'Enter' });
  const field = await screen.findByRole('combobox', { name: 'Search or create tags' });
  fireEvent.change(field, { target: { value: 'Temporary' } });
  await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
  expect(document.querySelector('.atlas-token-creator__chips')?.textContent).toContain('Temporary');
  await press('Cancel');
  await answer;
  expect(await assets.getCollectionTags(caves, 'tokens')).toEqual([]);
});

it('waits for a save under way where Atlas goes meanwhile, and names what it stored', async () => {
  const { api, unload } = await atlas();
  let store = (): void => undefined;
  const held = new Promise<void>((resolve) => { store = resolve; });
  fake.save.mockImplementation(async (options: SaveTokenPreviewsOptions) => { await held; return saving()(options); });
  const { answer } = await opened(api, [token('Orc')]);
  await press(/^Create/);
  unload();
  store();
  expect((await answer).map((each) => each?.name)).toEqual(['Orc']);
});

it('names a token whose save the vault could not tell the end of, and leaves what the GM\'s own draft has in doubt alone', async () => {
  const { api, caves } = await atlas();
  const wolf = { id: 'wolf', art: 'atlas-vtt/assets/Wolf.webp' };
  keepUnsettledPreviews('token', [wolf]);
  fake.save.mockImplementation(async ({ previews, onUnsettled }: SaveTokenPreviewsOptions) => {
    const record = { id: 'token-orc', type: 'token', name: 'Orc', imagePath: 'atlas-vtt/assets/Orc.webp', tags: [], collection: caves, createdAt: 1, modifiedAt: 1 } as unknown as TokenAsset;
    onUnsettled?.([{ id: previews[0]!.id, art: record.imagePath, record }]);
    throw new AssetRegistrationUncertainError([record]);
  });
  const { answer } = await opened(api, [token('Orc')], caves);
  // The library cannot be read, so nobody can say whether it holds the token.
  vi.spyOn(AssetService.prototype, 'getAssets').mockRejectedValue(new Error('The vault is away.'));
  await press(/^Create/);
  await press('Cancel');
  expect((await answer).map((each) => each?.id)).toEqual(['token-orc']);
  expect(hasUnsettledPreviews('token')).toBe(true);
  vi.restoreAllMocks();
});
