// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import type { AtlasApi, TokenEdit } from '../../../src/app/api/apiTypes';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

/** A plugin's edit of a card (`TokenEdit.set`) changes everything it names at once, however quickly it follows another. */
const converted = vi.hoisted(() => async (file: Blob) => ({ image: new Blob([`converted ${file.size}`]), thumbnail: null, preview: null, sourcePreview: new Blob(['card']) }));
vi.mock('../../../src/app/packages/components/asset-manager/token-creator/tokenImages', () => ({ convertForPreview: converted, cropTokenImage: converted, optimizeUpload: converted, convertTokenArt: converted }));
vi.mock('../../../src/app/services/ServiceManager', () => ({ ServiceManager: class {} }));
vi.mock('../../../src/app/MapLoader', () => ({ MapLoader: { load: vi.fn() } }));
vi.mock('../../../src/app/soundRemote/remoteMapView', () => ({ remoteMapView: () => null }));

const { createAtlasApi } = await import('../../../src/app/api/atlasApi');
const { releaseTokenEditor } = await import('../../../src/app/api/apiTokenEditor');
const { AssetService } = await import('../../../src/app/services/AssetService');
const { RingLibrary } = await import('../../../src/app/services/rings/RingLibrary');
const { discardCreatorDrafts } = await import('../../../src/app/packages/components/asset-manager/token-creator/creatorDraft');
const { useTokenPreviews } = await import('../../../src/app/packages/components/asset-manager/token-creator/useTokenPreviews');
const { useCreatorPlugins } = await import('../../../src/app/packages/components/asset-manager/token-creator/useCreatorPlugins');

function png(mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
  bytes[33] = mark;
  return bytes.buffer;
}

const apps: App[] = [];
beforeEach(() => {
  Reflect.set(AssetService, 'instance', null);
  URL.createObjectURL = vi.fn(() => 'blob:card');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  discardCreatorDrafts();
  releaseTokenEditor();
  for (const app of apps.splice(0)) RingLibrary.forApp(app).destroy();
});

/** Create tokens with one card, BakedOrc, and the edit a plugin's entry in its ring panel gets for it. */
async function bakedOrc(): Promise<{ edit: TokenEdit; card: () => { name: string; tags?: string[]; look?: object; file: File | null } }> {
  const { app } = createInMemoryApp();
  apps.push(app);
  await AssetService.getInstance(app).initialize();
  await RingLibrary.forApp(app).load();
  const api: AtlasApi = createAtlasApi(app, () => app, '1.0.0', { openAssetManager: () => undefined, openStartPage: async () => null });
  const view = renderHook(() => {
    const previews = useTokenPreviews('token', true);
    const host = useCreatorPlugins({ app, mode: 'token', previews, editToken: null, createTag: async (name) => name, takesCards: true, onCollection: () => undefined });
    return { previews, host };
  });
  act(() => view.result.current.previews.addFiles([new File(['baked'], 'BakedOrc.png', { type: 'image/png' })]));
  let handed: readonly TokenEdit[] = [];
  const remove = api.tokenEditor.addEntry({ title: 'Ring Studio', open: (edits) => { handed = edits; } });
  act(() => view.result.current.host.entriesFor!(view.result.current.previews.previews)[0]!.open());
  remove();
  return { edit: handed[0]!, card: () => view.result.current.previews.previews[0]! };
}

it('turns a baked token back into art and ring in one set: new art, name, tags and look together', async () => {
  const { edit, card } = await bakedOrc();
  await act(() => edit.set({ art: png(2), name: 'LiveOrc', tags: ['boss'], look: { ring: 'atlas:oak', colour: '#e93147' } }));
  expect(card()).toMatchObject({ name: 'LiveOrc', tags: ['boss'], look: { ring: 'atlas:oak', colour: '#e93147' } });
  expect(card().file?.name).not.toBe('BakedOrc.png');
});

it('keeps what one set changed when another follows before Create tokens renders again', async () => {
  const { edit, card } = await bakedOrc();
  await act(() => Promise.all([edit.set({ name: 'LiveOrc', look: { ring: 'atlas:oak' } }), edit.set({ art: png(3) })]));
  expect(card()).toMatchObject({ name: 'LiveOrc', look: { ring: 'atlas:oak' } });
});
