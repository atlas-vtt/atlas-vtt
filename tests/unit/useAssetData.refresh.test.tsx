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

it('shows the tags of tokens another writer added once it announces them, without reopening', async () => {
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
  const { result } = renderHook(() => useAssetData('tokens', collection, true));
  await waitFor(() => expect(result.current.tagsLoading).toBe(false));
  expect(result.current.availableTags).toEqual([]);

  const { fetch, manifest } = await pack();
  await act(async () => { await installBestiaryTokens(app, assets, collection, { fetch, manifest }); });

  await waitFor(() => expect(result.current.assets.map((asset) => asset.name).sort()).toEqual(['Black Dragon', 'Wolf']));
  await waitFor(() => expect(result.current.availableTags.map((tag) => tag.name).sort()).toEqual(['Beasts', 'Dragons']));
});
