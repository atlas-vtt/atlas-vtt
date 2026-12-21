// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { AssetService } from '../../src/app/services/AssetService';
import { AssetThumbnailService } from '../../src/app/services/AssetThumbnailService';
import { SettingsService } from '../../src/app/services/SettingsService';
import { installBestiaryTokens } from '../../src/app/services/stockPacks/bestiaryTokens';
import type { PackedFile } from '../../src/app/services/stockPacks/verifiedFetch';
import { useAssetData } from '../../src/app/packages/components/asset-manager/hooks/useAssetData';
import { sha256 } from '../../src/app/utils/hashing';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { TAG_GROUPS } from '../../src/app/services/tagGroups';

const ui: { app: App | null } = { app: null };

vi.mock('../../src/app/react/root/AtlasUIContext', () => ({ useAtlasUI: () => ({ app: ui.app, view: null }) }));
vi.mock('../../src/app/react/ViewStoreContext', () => ({ useOptionalAtlasStore: (_selector: unknown, fallback: unknown) => fallback }));

const HOST = 'https://assets.atlas-vtt.dev/starter/bestiary-2/';
const bytesOf = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer;
const described = async (key: string, bytes: ArrayBuffer): Promise<PackedFile> => ({ key, bytes: bytes.byteLength, sha256: await sha256(bytes) });

/** A pack of two tagged tokens served from memory, and the manifest to pin. */
async function pack(): Promise<{ fetch: (url: string) => Promise<ArrayBuffer>; manifest: PackedFile }> {
  const served = new Map<string, ArrayBuffer>();
  const credits = bytesOf('# Credits');
  served.set('credits.md', credits);
  const tokens = [];
  for (const [name, tag] of [['Wolf', 'Beasts'], ['Black Dragon', 'Dragons']] as const) {
    const key = `${name.toLowerCase().replace(/ /g, '-')}.webp`;
    const image = bytesOf(`RIFF____WEBPVP8 ${name}`);
    served.set(key, image);
    tokens.push({ ...(await described(key, image)), name, tags: [tag] });
  }
  const manifest = bytesOf(JSON.stringify({ format: 2, credits: await described('credits.md', credits), tokens }));
  served.set('manifest.json', manifest);
  return { fetch: async (url) => served.get(url.slice(HOST.length))!, manifest: await described('manifest.json', manifest) };
}

beforeEach(() => {
  vi.restoreAllMocks();
  AssetService.resetInstance();
});

/** An open asset manager on the default collection, hearing the workspace's events. */
async function openManager(): Promise<{
  app: App; assets: AssetService; collection: string; announce: (name: string) => void;
  result: { current: ReturnType<typeof useAssetData> }; select: (collection: string) => void;
}> {
  const { app } = createInMemoryApp();
  ui.app = app;
  const listeners = new Map<string, (() => void)[]>();
  vi.mocked(app.workspace.on).mockImplementation(((name: string, callback: () => void) => {
    listeners.set(name, [...(listeners.get(name) ?? []), callback]);
    return { name, callback };
  }) as never);
  vi.mocked(app.workspace.trigger).mockImplementation(((name: string) => {
    for (const callback of listeners.get(name) ?? []) callback();
  }) as never);
  await new SettingsService(app).initialize();
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  vi.spyOn(AssetThumbnailService, 'getInstance').mockReturnValue(new AssetThumbnailService(app, assets, () => new Promise<ArrayBuffer>(() => undefined)));
  const collection = assets.getDefaultCollectionId();
  const { result, rerender } = renderHook(({ selected }) => useAssetData('tokens', selected, true), { initialProps: { selected: collection } });
  await waitFor(() => expect(result.current.tagsLoading).toBe(false));
  return { app, assets, collection, result, announce: (name) => app.workspace.trigger(name), select: (selected) => rerender({ selected }) };
}

it('shows the tags of tokens another writer added once it announces them, without reopening', async () => {
  const { app, assets, collection, result } = await openManager();
  expect(result.current.availableTags).toEqual([]);

  const { fetch, manifest } = await pack();
  await act(async () => { await installBestiaryTokens(app, assets, collection, { fetch, manifest }); });

  await waitFor(() => expect(result.current.assets.map((asset) => asset.name).sort()).toEqual(['Black Dragon', 'Wolf']));
  await waitFor(() => expect(result.current.availableTags.map((tag) => tag.name).sort()).toEqual(['Beasts', 'Dragons']));
});

it('keeps the very same tags when a refresh finds them unchanged', async () => {
  const { assets, collection, announce, result } = await openManager();
  await act(async () => { await assets.createTag(collection, 'tokens', 'Beasts'); });
  await act(async () => { announce('atlas-vtt:refresh-assets'); });
  await waitFor(() => expect(result.current.availableTags.map((tag) => tag.name)).toEqual(['Beasts']));
  const before = result.current.tagsByGroup;

  const loads = vi.spyOn(assets, 'getCollectionTags');
  await act(async () => { announce('atlas-vtt:refresh-assets'); });
  await waitFor(() => expect(loads).toHaveBeenCalled());
  await act(async () => { await Promise.all(loads.mock.results.map((load) => load.value)); });

  expect(result.current.tagsByGroup).toBe(before);
});

it('shows the collection selected while a refresh waited, with its tags and assets, once the refresh ends', async () => {
  const { assets, collection, announce, result, select } = await openManager();
  const crypt = (await assets.createCollection('Crypt')).id;
  await assets.createTag(collection, 'tokens', 'Beasts');
  await assets.createTag(crypt, 'tokens', 'Undead');
  await assets.addTokenAsset({ name: 'Wolf', imagePath: 'atlas-vtt/assets/wolf.webp', tags: [], collection });
  await assets.addTokenAsset({ name: 'Ghoul', imagePath: 'atlas-vtt/assets/ghoul.webp', tags: [], collection: crypt });
  let listed = (): void => undefined;
  const reading = new Promise<void>((resolve) => { listed = resolve; });
  const collections = assets.getCollections.bind(assets);
  vi.spyOn(assets, 'getCollections').mockImplementationOnce(async () => { await reading; return collections(); });

  await act(async () => { announce('atlas-vtt:refresh-assets'); });
  act(() => { select(crypt); });
  await waitFor(() => expect(result.current.availableTags.map((tag) => tag.name)).toEqual(['Undead']));
  const tagLoads = vi.spyOn(assets, 'getCollectionTags');
  await act(async () => { listed(); });
  // The refresh ends with its tags, read for whichever collection it reads them for
  await waitFor(() => expect(tagLoads).toHaveBeenCalledTimes(TAG_GROUPS.length));
  await act(async () => { await Promise.all(tagLoads.mock.results.map((load) => load.value)); });

  expect(result.current.assets.map((asset) => asset.name)).toEqual(['Ghoul']);
  expect(result.current.availableTags.map((tag) => tag.name)).toEqual(['Undead']);
  expect(result.current.tagsCollection).toBe(crypt);
  expect(result.current.tagsLoading).toBe(false);
  expect(result.current.assetsLoading).toBe(false);
});
