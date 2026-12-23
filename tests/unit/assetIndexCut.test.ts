// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const METADATA_PATH = 'atlas-vtt/.atlas-data/assets-metadata.json';

beforeEach(() => AssetService.resetInstance());
afterEach(() => vi.restoreAllMocks());

it('keeps the index readable where a reload stops its write half way: the next start reads it, and rebuilds nothing', async () => {
  const { app, files } = createInMemoryApp({ folders: ['atlas-vtt/collections'] });
  const assets = AssetService.getInstance(app);
  await assets.initialize();
  await assets.createCollection('Monsters');
  const before = assets.loadedCollections().map((collection) => collection.id).sort();

  // Obsidian reloads while the index is being written: what was written of it stays, and nothing after it runs.
  const write = app.vault.adapter.write.getMockImplementation()!;
  app.vault.adapter.write = vi.fn(async (path: string, text: string) => {
    if (!path.startsWith(METADATA_PATH)) return write(path, text);
    files.set(path, text.slice(0, Math.floor(text.length / 2)));
    throw new Error('Obsidian reloaded');
  });
  await assets.createCollection('Dragons').catch(() => undefined);

  AssetService.resetInstance();
  app.vault.adapter.write = vi.fn(write);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const restarted = AssetService.getInstance(app);
  await restarted.initialize();
  expect(errors.mock.calls.filter(([message]) => String(message).includes('could not be read'))).toEqual([]);
  expect(restarted.loadedCollections().map((collection) => collection.id).sort()).toEqual(expect.arrayContaining(before));
});
