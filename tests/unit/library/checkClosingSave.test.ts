// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { TFile } from 'obsidian';
import { AssetService, type TokenAsset } from '../../../src/app/services/AssetService';
import { recordFilePath } from '../../../src/app/services/library/libraryPaths';
import { showNotice } from '../../../src/app/ui/notice';
import { createInMemoryApp, interceptWrites, type InMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn() }));

/**
 * A token registered while a vault check runs gets its record file from the check's closing save.
 * When that save cannot write it, the GM is told once, the record stays in this device's cache, and
 * every later save, the next vault check's and the first one after a start included, writes the file
 * until it lands.
 */

const HAG = 'atlas-vtt/assets/hag.webp';
const BAT = 'atlas-vtt/assets/bat.webp';

let vault: InMemoryApp;
let assets: AssetService;
let hag: TokenAsset;

beforeEach(async () => {
  vi.mocked(showNotice).mockClear();
  vault = createInMemoryApp({ files: { [HAG]: 'HAG', [BAT]: 'BAT' }, folders: ['atlas-vtt/collections'] });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.reconcileWithVault();
  hag = await assets.addTokenAsset({ name: 'Hag', imagePath: HAG, collection: AssetService.defaultCollectionId(), tags: [] });
});

/** Registers a bat while a vault check runs, and has the check's closing save fail on the bat's record file. */
async function batDuringFailingCheck(): Promise<{ bat: TokenAsset; letWritesThrough: () => void }> {
  const hagRecord = recordFilePath(hag)!;
  // Another device renamed the hag: the check reads its record file, and the bat is registered meanwhile (its save waits for the read).
  const edited = JSON.parse(vault.files.get(hagRecord)!) as { atlasRecord: { name: string } };
  edited.atlasRecord.name = 'Sea hag';
  await vault.app.vault.adapter.write(hagRecord, JSON.stringify(edited, null, 2));
  const read = vi.mocked(vault.app.vault.read);
  const original = read.getMockImplementation()!;
  let registered: Promise<TokenAsset> | null = null;
  read.mockImplementation(async (file: TFile) => {
    if (file.path === hagRecord && !registered) {
      registered = assets.addTokenAsset({ name: 'Bat', imagePath: BAT, collection: AssetService.defaultCollectionId(), tags: [] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return original(file);
  });
  const letWritesThrough = interceptWrites(vault.app.vault, 'create', (path) => {
    if (path.includes('/tokens/token-')) throw new Error('EACCES: permission denied');
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);

  await expect(assets.reconcileWithVault()).rejects.toThrow('library file');

  read.mockImplementation(original);
  const bat = await registered!;
  return { bat, letWritesThrough };
}

it('keeps the token whose record file the closing save could not write, in the index and in the cache', async () => {
  const { bat } = await batDuringFailingCheck();

  expect(vault.files.has(recordFilePath(bat)!)).toBe(false);
  expect(await assets.getAssetById(bat.id)).toMatchObject({ name: 'Bat', imagePath: BAT });
  expect(Object.keys(JSON.parse(vault.files.get('atlas-vtt/.atlas-data/assets-metadata.json')!).assets)).toContain(bat.id);
});

it('writes that record file with the next save of anything', async () => {
  const { bat, letWritesThrough } = await batDuringFailingCheck();
  letWritesThrough();

  await assets.updateAsset(hag.id, { tags: ['swamp'] });

  expect(JSON.parse(vault.files.get(recordFilePath(bat)!)!)).toMatchObject({ atlasRecord: { id: bat.id, name: 'Bat' } });
});

it('writes that record file with the next vault check, though nothing else changed', async () => {
  const { bat, letWritesThrough } = await batDuringFailingCheck();
  letWritesThrough();

  await assets.reconcileWithVault();

  expect(JSON.parse(vault.files.get(recordFilePath(bat)!)!)).toMatchObject({ atlasRecord: { id: bat.id, name: 'Bat' } });
});

it('tells the GM once that the record file could not be saved, and not again while it still cannot', async () => {
  const { bat } = await batDuringFailingCheck();
  await expect(assets.reconcileWithVault()).rejects.toThrow('library file');

  expect(showNotice).toHaveBeenCalledOnce();
  expect(vi.mocked(showNotice).mock.calls[0]?.[0]).toContain(recordFilePath(bat));
});

it('takes away the file of a record the check drops while another record file keeps failing', async () => {
  // A token made of an encounter's thumbnail is no token: the vault check drops it.
  const THUMBNAIL = 'atlas-vtt/assets/encounter-thumbnails/raid.png';
  vault.files.set(THUMBNAIL, 'RAID');
  const raid = await assets.addTokenAsset({ name: 'Raid', imagePath: THUMBNAIL, collection: AssetService.defaultCollectionId(), tags: [] });
  const hagRecord = recordFilePath(hag)!;
  const process = vi.mocked(vault.app.vault.process);
  const original = process.getMockImplementation()!;
  process.mockImplementation(async (file, edit) => {
    if (file.path === hagRecord) throw new Error('EACCES: permission denied');
    return original(file, edit);
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(assets.updateAsset(hag.id, { tags: ['swamp'] })).rejects.toThrow('library file');

  await expect(assets.reconcileWithVault()).rejects.toThrow('library file');

  expect(await assets.getAssetById(raid.id)).toBeNull();
  expect(vault.files.has(recordFilePath(raid)!)).toBe(false);
});

it('takes away the file of a record that left with the next encounter made while another record file keeps failing', async () => {
  const THUMBNAIL = 'atlas-vtt/assets/encounter-thumbnails/raid.png';
  vault.files.set(THUMBNAIL, 'RAID');
  const raid = await assets.addTokenAsset({ name: 'Raid', imagePath: THUMBNAIL, collection: AssetService.defaultCollectionId(), tags: [] });
  const hagRecord = recordFilePath(hag)!;
  const process = vi.mocked(vault.app.vault.process);
  const original = process.getMockImplementation()!;
  process.mockImplementation(async (file, edit) => {
    if (file.path === hagRecord) throw new Error('EACCES: permission denied');
    return original(file, edit);
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(assets.updateAsset(hag.id, { tags: ['swamp'] })).rejects.toThrow('library file');
  // The check drops the raid, and its file cannot be trashed this once.
  const trash = vi.spyOn(vault.app.fileManager, 'trashFile');
  trash.mockRejectedValueOnce(new Error('EBUSY: resource busy'));
  await expect(assets.reconcileWithVault()).rejects.toThrow('library file');
  expect(vault.files.has(recordFilePath(raid)!)).toBe(true);

  await expect(assets.createEncounter({ name: 'Ambush', collection: AssetService.defaultCollectionId(), tags: [], tokens: [] })).rejects.toThrow('library file');

  expect(vault.files.has(recordFilePath(raid)!)).toBe(false);
});

it('writes that record file at the next start', async () => {
  const { bat, letWritesThrough } = await batDuringFailingCheck();
  letWritesThrough();

  AssetService.resetInstance();
  const restarted = AssetService.getInstance(vault.app);
  await restarted.initialize();
  await restarted.reconcileWithVault();

  expect(JSON.parse(vault.files.get(recordFilePath(bat)!)!)).toMatchObject({ atlasRecord: { id: bat.id, name: 'Bat' } });
  expect(await restarted.getAssetById(bat.id)).toMatchObject({ name: 'Bat' });
});
