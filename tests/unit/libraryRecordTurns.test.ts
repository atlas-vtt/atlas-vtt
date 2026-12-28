// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { TFile } from 'obsidian';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

beforeEach(() => { AssetService.resetInstance(); });

const records = (files: ReadonlyMap<string, string>): string[] => [...files.keys()].filter((path) => /\/tokens\/token-.*\.json$/.test(path)).sort();

it('leaves a record deleted that a sync tool takes away while the records before it are written', async () => {
  const { app, files } = createInMemoryApp();
  app.workspace.trigger = vi.fn();
  const service = AssetService.getInstance(app);
  await service.initialize();
  const tokens = await service.addAssets(['Wolf', 'Bear', 'Owl'].map((name) => ({ type: 'token' as const, name, imagePath: `atlas-vtt/assets/${name}.webp`, collection: 'Default', tags: [], showRing: true })));
  expect(records(files)).toHaveLength(3);
  const process = app.vault.process.bind(app.vault);
  let gone: string | null = null;
  app.vault.process = vi.fn(async (file: TFile, change: (text: string) => string) => {
    const text = await process(file, change);
    if (gone === null) {
      gone = records(files).filter((path) => path !== file.path).at(-1)!;
      await app.vault.adapter.remove(gone);
    }
    return text;
  });
  await service.updateTagsOfAssets(tokens.map((asset) => ({ id: asset.id, tags: ['beast'] })));
  expect(gone).not.toBeNull();
  expect(records(files)).not.toContain(gone);
  expect(records(files)).toHaveLength(2);
});
