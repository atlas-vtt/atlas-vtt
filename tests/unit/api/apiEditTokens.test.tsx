// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { createAtlasApi } from '../../../src/app/api/atlasApi';
import type { AtlasApi, EditedTokens } from '../../../src/app/api/apiTypes';
import type { TokenPreview } from '../../../src/app/packages/components/asset-manager/token-creator/types';
import { AssetService } from '../../../src/app/services/AssetService';
import { removeHostedDialogs } from '../../../src/app/statblocks/editor/hostedDialog';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { stubLayout } from '../../mocks/jsdomLayout';

const fake = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews', () => ({ saveTokenPreviews: fake.save }));
stubLayout({ width: 800, height: 600 });

beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  vi.stubGlobal('ResizeObserver', class { observe(): void {} unobserve(): void {} disconnect(): void {} });
  fake.save.mockReset();
  fake.save.mockImplementation(async ({ previews }: { previews: TokenPreview[] }) => previews.length);
});
afterEach(() => {
  act(() => { removeHostedDialogs(); });
  cleanup();
  vi.unstubAllGlobals();
});

interface Atlas {
  readonly api: AtlasApi;
  readonly ids: Readonly<Record<'Orc' | 'Ogre' | 'Imp', string>>;
  readonly collections: Readonly<Record<'Caves' | 'Marsh', string>>;
  readonly unload: () => void;
}

/** Orc and Ogre in the caves, Imp in the marsh. */
async function atlas(): Promise<Atlas> {
  const { app } = createInMemoryApp();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collections = { Caves: (await assets.createCollection('Caves')).id, Marsh: (await assets.createCollection('Marsh')).id };
  const add = async (name: string, collection: string): Promise<string> =>
    (await assets.addTokenAsset({ name, imagePath: `atlas-vtt/assets/${name}.webp`, tags: [], collection, showRing: true })).id;
  const ids = { Orc: await add('Orc', collections.Caves), Ogre: await add('Ogre', collections.Caves), Imp: await add('Imp', collections.Marsh) };
  let running: App | null = app;
  return { api: createAtlasApi(app, () => running, '1.0.0'), ids, collections, unload: () => { running = null; act(() => { removeHostedDialogs(); }); } };
}

const editor = (): HTMLElement | null => document.querySelector('[data-token-creator]');
const names = (): string[] => screen.getAllByRole<HTMLInputElement>('textbox', { name: 'Token name' }).map((field) => field.value);

/** Opens the editor; the answer in an object, as a promise returned here would be waited for. */
async function opened(api: AtlasApi, ids: readonly string[]): Promise<{ readonly answer: Promise<EditedTokens> }> {
  let answer!: Promise<EditedTokens>;
  await act(async () => { answer = api.assetManager.editTokens(ids); });
  await waitFor(() => expect(editor()).not.toBeNull());
  return { answer };
}
/** Ends the exit motion of an editor that closed, which jsdom does not play. */
const away = (): void => act(() => { removeHostedDialogs(); });
const press = (name: string | RegExp): Promise<void> => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

it('opens the token editor on the tokens named, in that order and all selected, and says that they were saved', async () => {
  const { api, ids } = await atlas();
  const { answer } = await opened(api, [ids.Ogre, 'gone', ids.Orc, ids.Ogre]);
  expect(screen.getByRole('heading', { name: 'Edit tokens' })).toBeTruthy();
  expect(names()).toEqual(['Ogre', 'Orc']);
  await act(async () => { fireEvent.click(screen.getByRole('radio', { name: 'Oak' })); });
  await press(/^Update/);
  await expect(answer).resolves.toEqual({ saved: true });
  const { previews } = fake.save.mock.lastCall![0] as { previews: TokenPreview[] };
  expect(previews.map(({ name, look }) => [name, look?.ring])).toEqual([['Ogre', 'atlas:oak'], ['Orc', 'atlas:oak']]);
});

it('says that nothing was saved where the editor is closed, and that something was where only some could be', async () => {
  const { api, ids } = await atlas();
  const closed = await opened(api, [ids.Orc]);
  expect(screen.getByRole('heading', { name: 'Edit token' })).toBeTruthy();
  await press('Cancel');
  await expect(closed.answer).resolves.toEqual({ saved: false });
  away();

  fake.save.mockResolvedValueOnce(1);
  const partly = await opened(api, [ids.Orc, ids.Ogre]);
  await press(/^Update/);
  expect(editor()).not.toBeNull();
  await press('Cancel');
  await expect(partly.answer).resolves.toEqual({ saved: true });
});

it('leaves each token in its collection unless the GM chose another', async () => {
  const { api, ids } = await atlas();
  const { answer } = await opened(api, [ids.Orc, ids.Imp]);
  await press(/^Update/);
  await answer;
  expect(fake.save.mock.lastCall![0]).toMatchObject({ staysInCollection: true });
});

it('opens nothing for ids that name no token, nor a second editor over the first, and refuses what is no list', async () => {
  const { api, ids } = await atlas();
  await expect(api.assetManager.editTokens([])).resolves.toEqual({ saved: false });
  await expect(api.assetManager.editTokens(['gone'])).resolves.toEqual({ saved: false });
  expect(editor()).toBeNull();
  await expect(api.assetManager.editTokens('orc' as never)).rejects.toThrow('assetManager.editTokens: ids is no list');

  let [first, second]: Promise<EditedTokens>[] = [];
  await act(async () => { [first, second] = [api.assetManager.editTokens([ids.Orc]), api.assetManager.editTokens([ids.Ogre])]; });
  await expect(second).resolves.toEqual({ saved: false });
  await waitFor(() => expect(names()).toEqual(['Orc']));
  await press('Cancel');
  await expect(first).resolves.toEqual({ saved: false });
  away();
  const again = await opened(api, [ids.Ogre]);
  await press('Cancel');
  await again.answer;
});

it('goes with Atlas, and opens nothing once Atlas unloaded', async () => {
  const { api, ids, unload } = await atlas();
  const { answer } = await opened(api, [ids.Orc]);
  unload();
  await expect(answer).resolves.toEqual({ saved: false });
  expect(editor()).toBeNull();
  await expect(api.assetManager.editTokens([ids.Orc])).resolves.toEqual({ saved: false });
});

it('opens nothing where Atlas unloads while it reads the library', async () => {
  const { api, ids, unload } = await atlas();
  const answer = api.assetManager.editTokens([ids.Orc]);
  unload();
  await expect(answer).resolves.toEqual({ saved: false });
  expect(editor()).toBeNull();
});

it('goes with Atlas also before it is drawn for the first time, and can be opened again after', async () => {
  const { api, ids } = await atlas();
  let answer!: Promise<EditedTokens>;
  await act(async () => {
    answer = api.assetManager.editTokens([ids.Orc]);
    // Within one act React has the editor's root and has not drawn it yet.
    await vi.waitFor(() => expect(document.querySelector('.atlas-portal-host > .atlas-vtt-plugin')).not.toBeNull());
    expect(editor()).toBeNull();
    removeHostedDialogs();
  });
  await expect(answer).resolves.toEqual({ saved: false });
  const again = await opened(api, [ids.Orc]);
  await press('Cancel');
  await expect(again.answer).resolves.toEqual({ saved: false });
});
