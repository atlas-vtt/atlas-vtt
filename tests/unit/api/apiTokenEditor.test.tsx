// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi, TokenEdit } from '../../../src/app/api/apiTypes';
import { createAtlasApi, registerAtlasApi } from '../../../src/app/api/atlasApi';
import { releaseTokenEditor } from '../../../src/app/api/apiTokenEditor';
import { AssetService } from '../../../src/app/services/AssetService';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { isHeld } from '../../../src/app/ringPanel/heldPictures';
import { discardCreatorDrafts } from '../../../src/app/packages/components/asset-manager/token-creator/creatorDraft';
import { creatorRequests } from '../../../src/app/packages/components/asset-manager/token-creator/creatorRequests';
import { saveTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/saveTokenPreviews';
import { useTokenPreviews } from '../../../src/app/packages/components/asset-manager/token-creator/useTokenPreviews';
import { useCreatorPlugins } from '../../../src/app/packages/components/asset-manager/token-creator/useCreatorPlugins';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

// Workers and canvases do not exist in jsdom: every conversion answers at once.
const converted = vi.hoisted(() => async () => ({ image: new Blob(['token art']), thumbnail: null, preview: null, sourcePreview: new Blob(['card']) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({
  convertForPreview: converted, cropTokenImage: converted, optimizeUpload: converted, convertTokenArt: converted,
}));
vi.mock('../../../src/app/ringPanel/wholeArt', () => ({ convertWholeArt: () => Promise.reject(new Error('no workers')) }));

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}
const art = (name: string): File => new File([png()], `${name}.png`, { type: 'image/png' });

const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  let url = 0;
  URL.createObjectURL = vi.fn(() => `blob:${url++}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
  releaseTokenEditor();
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

async function atlas(): Promise<{ api: AtlasApi; app: App; files: Map<string, string>; assets: AssetService; collection: string; opened: string[] }> {
  const { app, files } = createInMemoryApp();
  apps.push(app);
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  const collection = (await assets.createCollection('Bestiary')).id;
  const opened: string[] = [];
  const api = createAtlasApi(app, () => app, '1.0.0', { openAssetManager: (tab) => { opened.push(tab ?? ''); }, openStartPage: async () => null });
  return { api, app, files, assets, collection, opened };
}

/** Create tokens as far as plugins reach it: its cards and what it lends their ring panels. */
function creator(app: App, takesCards = false, onCollection = (): void => undefined) {
  return renderHook(() => {
    const previews = useTokenPreviews('token', true);
    const host = useCreatorPlugins({ app, mode: 'token', previews, editToken: null, createTag: async (name) => name, takesCards, onCollection });
    return { previews, host };
  });
}

const settle = (): Promise<void> => act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });

/** The edits an entry is handed when the GM chooses it in the panel of `cards`. */
function chooseEntry(api: AtlasApi, host: ReturnType<typeof creator>['result']['current']['host'], cards: Parameters<NonNullable<typeof host.entriesFor>>[0]): readonly TokenEdit[] {
  let handed: readonly TokenEdit[] = [];
  const remove = api.tokenEditor.addEntry({ title: 'Ring Studio', icon: 'sparkles', open: (edits) => { handed = edits; } });
  const [entry] = host.entriesFor!(cards);
  expect(entry).toMatchObject({ title: 'Ring Studio', icon: 'sparkles' });
  act(() => entry!.open());
  remove();
  return handed;
}

const vaultAssets = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/'));

describe('an entry in the token editor\'s ring panel', () => {
  it('hands the cards to the plugin, whose changes show at once and leave no file until saved', async () => {
    const { api, app, files, assets, collection } = await atlas();
    const view = creator(app);
    act(() => view.result.current.previews.addFiles([art('Wyvern')]));
    await settle();
    const card = view.result.current.previews.previews[0]!;
    const [edit] = chooseEntry(api, view.result.current.host, [card]);
    expect(edit).toMatchObject({ id: null, name: 'Wyvern', size: 1, look: {} });
    expect(new Uint8Array((await edit!.art())!.data)).toEqual(new Uint8Array(png()));

    await act(() => edit!.set({ look: { ring: 'atlas:oak', over: { mask: png(9) }, art: { picture: png(), scale: 2, x: 0, y: 0 } }, name: 'Red wyvern', tags: ['Dragons'] }));
    const shown = view.result.current.previews.previews[0]!;
    expect(shown).toMatchObject({ name: 'Red wyvern', tags: ['Dragons'], look: { ring: 'atlas:oak' }, showRing: true });
    const mask = (shown.look!.over as { mask: string }).mask;
    expect(mask).toMatch(/^blob:/);
    expect(shown.look!.art).toBeUndefined();
    expect(isHeld(mask)).toBe(true);
    expect(edit!.look).toMatchObject({ over: { mask } });
    expect(vaultAssets(files)).toEqual([]);
    await expect(edit!.set({ look: { colour: 'gold' } })).rejects.toThrow('TokenEdit.set: look.colour');

    const saved = await saveTokenPreviews({ app, assetService: assets, mode: 'token', previews: view.result.current.previews.previews, collection, tags: [], waitForOptimized: async () => undefined });
    expect(saved).toBe(1);
    const [token] = await api.libraryTokens.list(collection);
    const stored = (token!.look!.over as { mask: string }).mask;
    expect(stored).toMatch(/^atlas-vtt\/assets\//);
    expect(files.has(stored)).toBe(true);
    await expect(edit!.saved).resolves.toBe(token!.id);
    expect(edit!.signal.aborted).toBe(true);
  });

  it('lets a creator closed unsaved take with it what plugins put on its cards, and ignores an edit kept after', async () => {
    const { api, app, files } = await atlas();
    const view = creator(app);
    act(() => view.result.current.previews.addFiles([art('Imp')]));
    await settle();
    const [edit] = chooseEntry(api, view.result.current.host, view.result.current.previews.previews);
    await act(() => edit!.set({ look: { background: { picture: png(4) } } }));
    const picture = (view.result.current.previews.previews[0]!.look!.background as { picture: string }).picture;
    act(() => view.result.current.previews.reset(null));
    view.unmount();
    await settle();

    expect(edit!.signal.aborted).toBe(true);
    await expect(edit!.saved).resolves.toBeNull();
    expect(isHeld(picture)).toBe(false);
    await expect(edit!.set({ name: 'Too late', look: { over: { mask: png(5) } } })).resolves.toBeUndefined();
    expect(vaultAssets(files)).toEqual([]);
  });

  it('reports a plugin that throws as it opens, and takes nothing else down', async () => {
    const { api, app } = await atlas();
    const view = creator(app);
    act(() => view.result.current.previews.addFiles([art('Imp')]));
    await settle();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    api.tokenEditor.addEntry({ title: 'Broken', open: () => { throw new Error('a plugin\'s own mistake'); } });
    expect(() => view.result.current.host.entriesFor!(view.result.current.previews.previews)[0]!.open()).not.toThrow();
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
    expect(() => api.tokenEditor.addEntry({ title: '', open: () => undefined })).toThrow('tokenEditor.addEntry');
  });
});

describe('tokenEditor.create', () => {
  it('opens Create tokens with a card for each, its look on it, in the collection named', async () => {
    const { api, app, collection, opened, files } = await atlas();
    const shown: string[] = [];
    const view = creator(app, true, (id: string) => { shown.push(id); });
    await act(() => api.tokenEditor.create([
      { art: png(), name: 'Goblin', tags: ['Greenskins'], look: { ring: null, background: { colour: '#224433' } } },
      { art: png(1), name: 'Hobgoblin' },
    ], collection));
    expect(opened).toEqual(['tokens']);
    expect(shown).toEqual([collection]);
    expect(view.result.current.previews.previews.map((card) => [card.name, card.tags, card.look, card.showRing])).toEqual([
      ['Goblin', ['Greenskins'], { ring: null, background: { colour: '#224433' } }, false],
      ['Hobgoblin', [], undefined, true],
    ]);
    expect(vaultAssets(files)).toEqual([]);
    await expect(api.tokenEditor.create([], collection)).rejects.toThrow('tokenEditor.create');
    await expect(api.tokenEditor.create([{ art: png(), name: 'Imp' }], 'nowhere')).rejects.toThrow('no collection');
  });

  it('withdraws cards no creator took when Atlas unloads, with the pictures they held', async () => {
    const { app, collection } = await atlas();
    const plugin = { app, manifest: { version: '1.0.0' }, register: vi.fn() };
    registerAtlasApi(plugin as never, { openAssetManager: () => undefined, openStartPage: async () => null });
    const api = (plugin as unknown as { api: AtlasApi }).api;
    const call = api.tokenEditor.create([{ art: png(), name: 'Imp', look: { over: { mask: png(3) } } }], collection);
    await vi.waitFor(() => expect(creatorRequests.list()).toHaveLength(1));
    const mask = creatorRequests.list()[0]!.images[0]!.look!.over as { mask: string };
    for (const [unload] of plugin.register.mock.calls as [() => void][]) unload();
    await expect(call).rejects.toThrow('unloaded');
    expect(creatorRequests.list()).toEqual([]);
    expect(isHeld(mask.mask)).toBe(false);
  });
  it('lets go of what it held for the cards before one failed, which no creator then takes', async () => {
    const { api, assets, collection } = await atlas();
    const held: string[] = [];
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      const url = createObjectURL(blob);
      held.push(url);
      return url;
    });
    vi.spyOn(assets, 'createTag').mockRejectedValueOnce(new Error('The tags could not be written'));

    await expect(api.tokenEditor.create([
      { art: png(1), name: 'One', look: { background: { picture: png(9) } } },
      { art: png(2), name: 'Two', tags: ['goblin'] },
    ], collection)).rejects.toThrow('could not be written');

    expect(held).toHaveLength(1);
    expect(isHeld(held[0]!)).toBe(false);
    expect(creatorRequests.list()).toEqual([]);
  });
});
